use russh::{
    client,
    keys::{
        self,
        agent::{client::AgentClient, AgentIdentity},
        HashAlg, PrivateKeyWithHashAlg, PublicKeyOrCertificate,
    },
    Disconnect,
};
use russh_sftp::{
    client::{error::Error as SftpError, SftpSession},
    protocol::StatusCode,
};
use serde::Serialize;
use std::{io::Write, path::PathBuf, sync::Arc, time::Duration};
use tauri::State;
use tokio::{
    sync::{MappedMutexGuard, Mutex, MutexGuard},
    time::timeout,
};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const READ_WRITE_TIMEOUT: Duration = Duration::from_secs(15);
const DISCONNECT_TIMEOUT: Duration = Duration::from_secs(3);
const KEEPALIVE_INTERVAL: Duration = Duration::from_secs(30);

#[derive(Serialize, Clone, Debug)]
pub struct SshEntry {
    pub name: String,
    pub is_dir: bool,
}

type Session = client::Handle<Verifier>;

pub struct SshConnection {
    session: Session,
    sftp: SftpSession,
    pub folder_path: String,
}

#[derive(Default)]
pub struct SshState(pub Mutex<Option<SshConnection>>);

impl SshState {
    async fn active_connection(&self) -> Result<MappedMutexGuard<'_, SshConnection>, String> {
        MutexGuard::try_map(self.0.lock().await, Option::as_mut)
            .map_err(|_| "Nenhuma sessão SSH ativa.".to_string())
    }
}

fn credential_entry(host: &str, port: &str, username: &str, kind: &str) -> Result<keyring::Entry, String> {
    if !matches!(kind, "password" | "key-passphrase") {
        return Err("Tipo de credencial inválido.".into());
    }
    let host = host.trim().to_lowercase();
    let port = port.trim();
    let port = port.parse::<u16>().map(|p| p.to_string()).unwrap_or_else(|_| port.into());
    let account = format!("{host}:{port}:{}:{kind}", username.trim());
    keyring::Entry::new("com.elias.nexus.ssh", &account)
        .map_err(|e| format!("Não foi possível acessar o gerenciador de credenciais: {e}"))
}

#[tauri::command]
pub async fn save_ssh_secret(
    host: String,
    port: String,
    username: String,
    kind: String,
    secret: String,
) -> Result<(), String> {
    credential_entry(&host, &port, &username, &kind)?
        .set_password(&secret)
        .map_err(|e| format!("Não foi possível salvar a credencial segura: {e}"))
}

#[tauri::command]
pub async fn delete_ssh_secret(
    host: String,
    port: String,
    username: String,
    kind: String,
) -> Result<(), String> {
    match credential_entry(&host, &port, &username, &kind)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Não foi possível remover a credencial segura: {e}")),
    }
}

fn normalize_sftp_path(raw: &str) -> String {
    let mut cleaned = raw.trim().replace('\\', "/");
    while cleaned.contains("//") {
        cleaned = cleaned.replace("//", "/");
    }
    if cleaned.is_empty() || cleaned == "/" {
        return "/".to_string();
    }

    if !cleaned.starts_with('/') {
        cleaned = format!("/{cleaned}");
    }
    if cleaned.len() > 1 && cleaned.ends_with('/') {
        cleaned.pop();
    }
    cleaned
}

async fn resolve_target_folder(sftp: &SftpSession, path: &str) -> Result<String, String> {
    let trimmed = path.trim();
    let path = if trimmed.is_empty() || trimmed == "." || trimmed == "~" || trimmed == "/~" {
        let home = sftp.canonicalize(".").await.map_err(error_message)?;
        normalize_sftp_path(&home)
    } else if let Some(rest) = trimmed
        .strip_prefix("~/")
        .or_else(|| trimmed.strip_prefix("~\\"))
        .or_else(|| trimmed.strip_prefix("/~/"))
    {
        let home = sftp.canonicalize(".").await.map_err(error_message)?;
        normalize_sftp_path(&format!("{home}/{rest}"))
    } else {
        normalize_sftp_path(trimmed)
    };

    let attrs = sftp.metadata(path.as_str()).await.map_err(error_message)?;
    if !attrs.is_dir() {
        return Err("O caminho informado não é uma pasta.".into());
    }
    Ok(path)
}

impl SshConnection {
    fn file_path(&self, filename: &str) -> Result<String, String> {
        if filename.is_empty() || filename.contains(['\\', '/', ':', '\0']) || matches!(filename, "." | "..")
        {
            return Err("Nome de arquivo inválido.".into());
        }

        let folder = self.folder_path.strip_suffix('/').unwrap_or(&self.folder_path);
        Ok(format!("{folder}/{filename}"))
    }
}

fn error_message(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn ssh_dir() -> Result<PathBuf, String> {
    std::env::home_dir().map(|p| p.join(".ssh")).ok_or_else(|| "Pasta pessoal indisponível.".into())
}

struct Verifier {
    host: String,
    port: u16,
    trusted: Option<String>,
}

#[derive(Debug)]
struct HandshakeError(String);
impl From<russh::Error> for HandshakeError {
    fn from(e: russh::Error) -> Self {
        Self(error_message(e))
    }
}

impl client::Handler for Verifier {
    type Error = HandshakeError;
    async fn check_server_key(&mut self, server: &PublicKeyOrCertificate) -> Result<bool, Self::Error> {
        let PublicKeyOrCertificate::PublicKey { key, .. } = server else {
            return Err(HandshakeError("Certificado de host não configurado.".into()));
        };
        self.verify(key).map_err(HandshakeError)?;
        Ok(true)
    }
}

impl Verifier {
    fn verify(&self, key: &keys::PublicKey) -> Result<(), String> {
        self.verify_in_dir(key, &ssh_dir()?)
    }

    fn verify_in_dir(&self, key: &keys::PublicKey, dir: &std::path::Path) -> Result<(), String> {
        let file = dir.join("known_hosts");
        let contents = match std::fs::read_to_string(&file) {
            Ok(s) => s,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
            Err(e) => return Err(error_message(e)),
        };
        let encoded = key.to_openssh().map_err(error_message)?;

        Self::check_revocation(&contents, key, &encoded)?;
        let known =
            keys::known_hosts::known_host_keys_path(&self.host, self.port, &file).map_err(error_message)?;
        if known.iter().any(|(_, k)| k.key_data() == key.key_data()) {
            return Ok(());
        }

        self.require_trusted_fingerprint(key, known.is_empty())?;

        let previous: Vec<_> = known.iter().filter(|(_, k)| k.algorithm() == key.algorithm()).collect();
        if previous.is_empty() {
            return keys::known_hosts::learn_known_hosts_path(&self.host, self.port, key, file)
                .map_err(error_message);
        }

        let old_keys: Vec<_> = previous.into_iter().filter_map(|(_, k)| k.to_openssh().ok()).collect();
        self.replace_host_key(dir, file, &contents, &encoded, &old_keys)
    }

    fn check_revocation(contents: &str, key: &keys::PublicKey, encoded: &str) -> Result<(), String> {
        use keys::ssh_key::known_hosts::{KnownHosts, Marker};

        for entry in KnownHosts::new(contents).flatten() {
            if entry.marker() == Some(&Marker::Revoked) && entry.public_key().key_data() == key.key_data() {
                return Err("Chave de servidor revogada.".into());
            }
        }

        // Fallback for lines with host patterns ssh-key might reject while still marking @revoked.
        // Format: `@revoked <hostnames> <algo> <base64> [comment]`
        let target_blob = encoded.split_whitespace().nth(1);
        if contents.lines().any(|raw_line| {
            let line = raw_line.split('#').next().unwrap_or("").trim_start();
            let mut parts = line.split_whitespace();
            parts.next() == Some("@revoked") && parts.nth(2) == target_blob
        }) {
            return Err("Chave de servidor revogada.".into());
        }

        Ok(())
    }

    fn require_trusted_fingerprint(&self, key: &keys::PublicKey, is_new_host: bool) -> Result<(), String> {
        let fingerprint = key
            .fingerprint(HashAlg::Sha256)
            .as_bytes()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>();
        if self.trusted.as_deref() != Some(&fingerprint) {
            let reason = if is_new_host { "HOST_KEY_UNKNOWN" } else { "HOST_KEY_CHANGED" };
            return Err(format!("{reason}:{fingerprint}"));
        }

        Ok(())
    }

    fn replace_host_key(
        &self,
        dir: &std::path::Path,
        file: PathBuf,
        contents: &str,
        encoded: &str,
        old_keys: &[String],
    ) -> Result<(), String> {
        // Retain other hosts and algorithms when replacing a confirmed key.
        std::fs::create_dir_all(dir).map_err(error_message)?;
        let name = if self.port == 22 { self.host.clone() } else { format!("[{}]:{}", self.host, self.port) };
        let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(error_message)?;
        for line in contents.lines() {
            Self::write_preserved_entry(&mut tmp, line, &name, encoded, old_keys)?;
        }
        writeln!(tmp, "{name} {encoded}").map_err(error_message)?;
        tmp.as_file().sync_all().map_err(error_message)?;
        if std::fs::read_to_string(&file).map_err(error_message)? != contents {
            return Err("known_hosts foi alterado. Tente novamente.".into());
        }
        tmp.persist(file).map_err(error_message)?;
        Ok(())
    }

    fn write_preserved_entry(
        tmp: &mut tempfile::NamedTempFile,
        line: &str,
        name: &str,
        encoded: &str,
        old_keys: &[String],
    ) -> Result<(), String> {
        let mut parts = line.split_whitespace();
        let names = parts.next().unwrap_or("");
        let algo = parts.next();
        let body = parts.next();
        let replace = old_keys.iter().any(|s| s.split_whitespace().nth(1) == body);
        if replace && names.starts_with("|1|") {
            return Err("Atualize a entrada com hash no known_hosts após verificar a chave.".into());
        }
        if replace && algo == encoded.split_whitespace().next() && names.split(',').any(|n| n == name) {
            let rest = names.split(',').filter(|n| *n != name).collect::<Vec<_>>().join(",");
            if !rest.is_empty() {
                writeln!(tmp, "{rest}{}", &line[names.len()..]).map_err(error_message)?;
            }
        } else {
            writeln!(tmp, "{line}").map_err(error_message)?;
        }

        Ok(())
    }
}

async fn rsa_hash(session: &Session, algorithm: keys::Algorithm) -> Result<Option<HashAlg>, String> {
    if !algorithm.is_rsa() {
        return Ok(None);
    }
    Ok(session.best_supported_rsa_hash().await.map_err(error_message)?.flatten())
}

async fn password_accepted(session: &mut Session, user: &str, password: &str) -> Result<bool, String> {
    let result = session.authenticate_password(user, password).await.map_err(error_message)?;
    Ok(result.success())
}

async fn authenticate_key(
    session: &mut Session,
    user: &str,
    path: PathBuf,
    phrase: Option<String>,
) -> Result<(bool, bool), String> {
    let (key, used_passphrase) = tokio::task::spawn_blocking(move || {
        if !path.is_file() {
            return Err("Arquivo de chave privada não encontrado.".to_string());
        }
        let raw = std::fs::read_to_string(&path)
            .map_err(|e| format!("Não foi possível ler o arquivo de chave privada: {e}"))?;
        if let Ok(key) = keys::decode_secret_key(&raw, None) {
            return Ok((key, false));
        }
        match phrase.as_deref() {
            Some(secret) => keys::decode_secret_key(&raw, Some(secret))
                .map(|key| (key, true))
                .map_err(|e| {
                    format!(
                        "Não foi possível abrir a chave privada. Confira a frase secreta e o formato. {e}"
                    )
                }),
            None => Err(
                "A chave privada está protegida por frase secreta. Informe a frase secreta para continuar."
                    .to_string(),
            ),
        }
    })
    .await
    .map_err(error_message)??;
    let hash = rsa_hash(session, key.algorithm()).await?;
    let identity = PrivateKeyWithHashAlg::new(Arc::new(key), hash);
    let result = session.authenticate_publickey(user, identity).await.map_err(error_message)?;
    Ok((result.success(), used_passphrase))
}

#[cfg(any(windows, unix))]
async fn authenticate_agent(session: &mut Session, user: &str) -> Result<bool, String> {
    #[cfg(windows)]
    let mut agent =
        AgentClient::connect_named_pipe(r"\\.\pipe\openssh-ssh-agent").await.map_err(error_message)?;
    #[cfg(unix)]
    let mut agent = AgentClient::connect_env().await.map_err(error_message)?;
    for id in agent.request_identities().await.map_err(error_message)? {
        let AgentIdentity::PublicKey { key, .. } = id else {
            continue;
        };
        let hash = rsa_hash(session, key.algorithm()).await?;
        let auth = session.authenticate_publickey_with(user, key, hash, &mut agent);
        if auth.await.map_err(error_message)?.success() {
            return Ok(true);
        }
    }
    Ok(false)
}

struct SshEndpoint<'a> {
    host: &'a str,
    port: u16,
    username: &'a str,
}

impl<'a> SshEndpoint<'a> {
    fn parse(host: &'a str, port: &str, username: &'a str) -> Result<Self, String> {
        let host = host.trim();
        let port = port.trim();
        let port_number = port
            .parse::<u16>()
            .ok()
            .filter(|port| *port > 0)
            .ok_or("Informe uma porta válida entre 1 e 65535.")?;
        if host.is_empty() {
            return Err("Informe o endereço do servidor SSH.".into());
        }
        if !host.chars().all(|c| c.is_alphanumeric() || ".-_:".contains(c)) {
            return Err("Host SSH inválido.".into());
        }
        let user = username.trim();
        if user.is_empty() {
            return Err("Informe o usuário SSH.".into());
        }

        Ok(Self { host, port: port_number, username: user })
    }

    async fn open_session(&self, trusted_fingerprint: Option<String>) -> Result<Session, String> {
        let verifier =
            Verifier { host: self.host.to_lowercase(), port: self.port, trusted: trusted_fingerprint };

        let mut config = client::Config::default();
        config.keepalive_interval = Some(KEEPALIVE_INTERVAL);
        let config = Arc::new(config);
        let connect = client::connect(config, (self.host, self.port), verifier);
        timeout(CONNECT_TIMEOUT, connect)
            .await
            .map_err(|_| "Tempo de conexão SSH esgotado.")?
            .map_err(|e| e.0)
    }

    async fn authenticate(
        &self,
        session: &mut Session,
        private_key_path: Option<String>,
        key_passphrase: Option<String>,
        password: Option<String>,
    ) -> Result<Option<(&'static str, String)>, String> {
        let user = self.username;
        let password = password.filter(|p| !p.is_empty());
        let phrase = key_passphrase.filter(|p| !p.is_empty());
        let path = private_key_path.as_deref().map(str::trim).filter(|s| !s.is_empty());
        // Never fall back to another identity when a key is explicitly selected.
        if let Some(path) = path {
            let secret = match &phrase {
                Some(p) => Some(p.clone()),
                None => self.stored_secret("key-passphrase")?,
            };
            let (accepted, used_passphrase) =
                authenticate_key(session, user, path.into(), secret).await?;
            if !accepted {
                return Err("O servidor recusou a chave selecionada.".to_string());
            }
            return Ok(if used_passphrase {
                phrase.map(|p| ("key-passphrase", p))
            } else {
                None
            });
        }
        if let Some(pass) = password {
            if !password_accepted(session, user, &pass).await? {
                return Err("O servidor recusou a senha SSH.".into());
            }
            return Ok(Some(("password", pass)));
        }

        self.authenticate_automatically(session, phrase).await
    }

    fn stored_secret(&self, kind: &str) -> Result<Option<String>, String> {
        let entry = credential_entry(self.host, &self.port.to_string(), self.username, kind)?;
        match entry.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(format!("Não foi possível ler a credencial segura: {e}")),
        }
    }

    async fn authenticate_automatically(
        &self,
        session: &mut Session,
        phrase: Option<String>,
    ) -> Result<Option<(&'static str, String)>, String> {
        let user = self.username;
        #[cfg(any(windows, unix))]
        if phrase.is_none() && authenticate_agent(session, user).await.unwrap_or(false) {
            return Ok(None);
        }

        if let Ok(dir) = ssh_dir() {
            let key_secret = match &phrase {
                Some(p) => Some(p.clone()),
                None => self.stored_secret("key-passphrase")?,
            };
            let mut last_key_err = None;
            for name in ["id_ed25519", "id_ecdsa", "id_rsa"] {
                let path = dir.join(name);
                if !path.is_file() {
                    continue;
                }
                match authenticate_key(session, user, path, key_secret.clone()).await {
                    Ok((true, used_passphrase)) => {
                        return Ok(if used_passphrase {
                            phrase.map(|p| ("key-passphrase", p))
                        } else {
                            None
                        });
                    }
                    Ok((false, _)) => {}
                    Err(e) => last_key_err = Some(e),
                }
            }
            if phrase.is_some() {
                if let Some(err) = last_key_err {
                    return Err(err);
                }
            }
        }

        #[cfg(any(windows, unix))]
        if phrase.is_some() && authenticate_agent(session, user).await.unwrap_or(false) {
            return Ok(None);
        }

        if phrase.is_none() {
            if let Some(pass) = self.stored_secret("password")? {
                if password_accepted(session, user, &pass).await? {
                    return Ok(None);
                }
            }
        }
        Err("Falha na autenticação. Verifique o agente SSH, a chave ou a senha.".into())
    }
}

async fn open_sftp(session: &Session) -> Result<SftpSession, String> {
    let sftp = timeout(READ_WRITE_TIMEOUT, async {
        let channel = session.channel_open_session().await.map_err(error_message)?;
        channel.request_subsystem(true, "sftp").await.map_err(error_message)?;
        SftpSession::new(channel.into_stream()).await.map_err(error_message)
    })
    .await
    .map_err(|_| "Tempo de abertura do SFTP esgotado.")??;
    sftp.set_timeout(READ_WRITE_TIMEOUT.as_secs());
    Ok(sftp)
}

async fn close_connection(conn: SshConnection, max_wait: Duration) {
    let _ = timeout(max_wait, async {
        let _ = conn.sftp.close().await;
        let _ = conn.session.disconnect(Disconnect::ByApplication, "", "").await;
    })
    .await;
}

// Keep the public parameter name "caminho" for existing Tauri callers.
#[tauri::command]
pub async fn connect_ssh(
    state: State<'_, SshState>,
    host: String,
    port: String,
    username: String,
    caminho: String,
    password: Option<String>,
    key_passphrase: Option<String>,
    private_key_path: Option<String>,
    trusted_fingerprint: Option<String>,
) -> Result<(), String> {
    let endpoint = SshEndpoint::parse(&host, &port, &username)?;
    let mut guard = state.0.lock().await;
    // Clear and gracefully close any previous session before establishing a new one.
    if let Some(old) = guard.take() {
        close_connection(old, DISCONNECT_TIMEOUT).await;
    }

    let mut session = endpoint.open_session(trusted_fingerprint).await?;
    let credential = timeout(
        READ_WRITE_TIMEOUT,
        endpoint.authenticate(&mut session, private_key_path, key_passphrase, password),
    )
    .await
    .map_err(|_| "Tempo de autenticação SSH esgotado.")??;

    let sftp = open_sftp(&session).await?;

    let folder_path = resolve_target_folder(&sftp, &caminho).await?;
    if let Some((kind, secret)) = credential {
        save_ssh_secret(host, port, username, kind.into(), secret).await?;
    }
    *guard = Some(SshConnection { session, sftp, folder_path });
    Ok(())
}

#[tauri::command]
pub async fn disconnect_ssh(state: State<'_, SshState>) -> Result<(), String> {
    if let Some(old) = state.0.lock().await.take() {
        close_connection(old, READ_WRITE_TIMEOUT).await;
    }
    Ok(())
}

#[tauri::command]
pub async fn ssh_file_exists(state: State<'_, SshState>, filename: String) -> Result<bool, String> {
    let conn = state.active_connection().await?;
    match conn.sftp.metadata(conn.file_path(&filename)?).await {
        Ok(m) => Ok(!m.is_dir()),
        Err(SftpError::Status(s)) if s.status_code == StatusCode::NoSuchFile => Ok(false),
        Err(e) => Err(error_message(e)),
    }
}

#[tauri::command]
pub async fn ssh_read_file(state: State<'_, SshState>, filename: String) -> Result<String, String> {
    let conn = state.active_connection().await?;

    let path = conn.file_path(&filename)?;
    let bytes = conn.sftp.read(path).await.map_err(error_message)?;
    String::from_utf8(bytes).map_err(error_message)
}

// Keep the temporary file in the same directory as the vault. EXCLUDE
// prevents an existing file or symlink from being opened for writing.
async fn write_atomic(conn: &SshConnection, filename: &str, data: &[u8]) -> Result<(), String> {
    use russh_sftp::protocol::{FileAttributes, OpenFlags};
    use std::hash::{BuildHasher, RandomState};
    use tokio::io::AsyncWriteExt;

    let target = conn.file_path(filename)?;
    let nonce = RandomState::new().hash_one((std::process::id(), std::time::SystemTime::now()));
    let tmp = conn.file_path(&format!(".nexus-{nonce:016x}.tmp"))?;
    let sftp = &conn.sftp;
    let mut attrs = FileAttributes::empty();
    attrs.permissions = Some(0o600);
    let flags = OpenFlags::CREATE | OpenFlags::EXCLUDE | OpenFlags::WRITE;
    let mut file = sftp
        .open_with_flags_and_attributes(tmp.as_str(), flags, attrs)
        .await
        .map_err(|e| format!("Não foi possível criar o arquivo temporário no servidor: {e}"))?;

    let write_result: Result<(), String> = async {
        file.write_all(data).await.map_err(error_message)?;
        // russh-sftp's flush drains all pending write ACKs and sends fsync when supported.
        file.flush().await.map_err(error_message)?;
        let size = file.metadata().await.map_err(error_message)?.size;
        if size.is_some_and(|n| n != data.len() as u64) {
            return Err("O tamanho do arquivo temporário não corresponde aos dados enviados.".into());
        }
        Ok(())
    }
    .await;
    // Always finish the handle before renaming, including on Windows.
    let close_result = file.close().await.map_err(error_message);
    let result = match write_result.and(close_result) {
        Err(e) => Err(format!("Falha ao gravar o arquivo temporário: {e}")),
        Ok(()) => match sftp.posix_rename(tmp.as_str(), target.as_str()).await {
            Ok(true) => Ok(()),
            Ok(false) => Err("O servidor SFTP não oferece substituição atômica (posix-rename@openssh.com). O cofre não foi alterado.".into()),
            // A lost reply can mean the rename succeeded. Never retry by truncating the vault.
            Err(e) => Err(format!("Não foi possível confirmar a gravação do cofre. Verifique a versão remota antes de tentar novamente. {e}")),
        }
    };
    if result.is_err() {
        // Only this attempt's temporary file is eligible for cleanup.
        let _ = sftp.remove_file(tmp).await;
    }
    result
}

#[tauri::command]
pub async fn ssh_write_file(
    state: State<'_, SshState>,
    filename: String,
    content: String,
) -> Result<(), String> {
    let conn = state.active_connection().await?;
    write_atomic(&conn, &filename, content.as_bytes()).await
}

#[tauri::command]
pub async fn ssh_delete_file(state: State<'_, SshState>, filename: String) -> Result<(), String> {
    let conn = state.active_connection().await?;
    conn.sftp.remove_file(conn.file_path(&filename)?).await.map_err(error_message)
}

#[tauri::command]
pub async fn ssh_list_dir(state: State<'_, SshState>, path: Option<String>) -> Result<Vec<SshEntry>, String> {
    let conn = state.active_connection().await?;
    let target = match path {
        Some(p) if !p.trim().is_empty() => resolve_target_folder(&conn.sftp, &p).await?,
        _ => conn.folder_path.clone(),
    };
    let mut result = Vec::new();
    for entry in conn.sftp.read_dir(target).await.map_err(error_message)? {
        let name = entry.file_name();
        if name.is_empty() || matches!(name.as_str(), "." | "..") {
            continue;
        }
        let meta = entry.metadata();
        let is_dir = if meta.is_symlink() {
            conn.sftp.metadata(entry.path()).await.is_ok_and(|m| m.is_dir())
        } else {
            meta.is_dir()
        };
        result.push(SshEntry { name, is_dir });
    }
    result.sort_by_key(|e| (!e.is_dir, e.name.to_lowercase()));
    Ok(result)
}

#[tauri::command]
pub async fn ssh_set_path(state: State<'_, SshState>, path: String) -> Result<(), String> {
    let mut conn = state.active_connection().await?;
    conn.folder_path = resolve_target_folder(&conn.sftp, &path).await?;
    Ok(())
}

#[tauri::command]
pub async fn ssh_home_dir(state: State<'_, SshState>) -> Result<String, String> {
    let conn = state.active_connection().await?;
    resolve_target_folder(&conn.sftp, ".").await
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY_1: &str = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJdD7y3aLq454yWBdwLWbieU1ebz9/cu7/QEXn9OIeZJ";
    const KEY_2: &str = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA6rWI3G1sz07DnfFlrouTcysQlj2P+jpNSOEWD9OJ3X";

    fn sample_key(openssh: &str) -> keys::PublicKey {
        openssh.parse().expect("valid openssh public key")
    }

    fn hex_sha256(key: &keys::PublicKey) -> String {
        key.fingerprint(HashAlg::Sha256)
            .as_bytes()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect()
    }

    #[test]
    fn normalizes_sftp_paths_consistently_with_frontend() {
        assert_eq!(normalize_sftp_path(""), "/");
        assert_eq!(normalize_sftp_path("   "), "/");
        assert_eq!(normalize_sftp_path("/"), "/");
        assert_eq!(normalize_sftp_path("///"), "/");
        assert_eq!(normalize_sftp_path("/home/user/vault/"), "/home/user/vault");
        assert_eq!(normalize_sftp_path("home//user\\vault/"), "/home/user/vault");
        assert_eq!(normalize_sftp_path("C:\\Users\\elias\\vault"), "/C:/Users/elias/vault");
        assert_eq!(normalize_sftp_path("C:"), "/C:");
    }

    #[test]
    fn rejects_path_traversal_filenames() {
        let check = |name: &str| -> bool {
            !(name.is_empty()
                || name.contains(['\\', '/', ':', '\0'])
                || matches!(name, "." | ".."))
        };
        assert!(check("vault.json"));
        assert!(check("nexus-vault.json"));
        assert!(check(".nexus-0123abcdef.tmp"));
        assert!(!check(""));
        assert!(!check("."));
        assert!(!check(".."));
        assert!(!check("../vault.json"));
        assert!(!check("sub/vault.json"));
        assert!(!check("sub\\vault.json"));
        assert!(!check("C:vault.json"));
        assert!(!check("vault\0.json"));
    }

    #[test]
    fn parses_and_validates_ssh_endpoint() {
        let ep = SshEndpoint::parse(" example.com ", " 022 ", " alice ").expect("valid endpoint");
        assert_eq!(ep.host, "example.com");
        assert_eq!(ep.port, 22);
        assert_eq!(ep.username, "alice");

        assert!(SshEndpoint::parse("", "22", "alice").is_err());
        assert!(SshEndpoint::parse("bad host", "22", "alice").is_err());
        assert!(SshEndpoint::parse("example.com", "0", "alice").is_err());
        assert!(SshEndpoint::parse("example.com", "70000", "alice").is_err());
        assert!(SshEndpoint::parse("example.com", "22", "   ").is_err());
    }

    #[test]
    fn verifier_tofu_and_host_key_replacement_preserve_aliases() {
        let dir = tempfile::tempdir().expect("tempdir");
        let k1 = sample_key(KEY_1);
        let k2 = sample_key(KEY_2);
        let fp1 = hex_sha256(&k1);
        let fp2 = hex_sha256(&k2);

        // 1. Unknown host without trusted fingerprint -> HOST_KEY_UNKNOWN:<fp1>
        let untrusted = Verifier { host: "example.com".into(), port: 2222, trusted: None };
        assert_eq!(
            untrusted.verify_in_dir(&k1, dir.path()).unwrap_err(),
            format!("HOST_KEY_UNKNOWN:{fp1}")
        );

        // 2. Unknown host with matching trusted fingerprint -> learns key
        let trusted1 = Verifier { host: "example.com".into(), port: 2222, trusted: Some(fp1) };
        trusted1.verify_in_dir(&k1, dir.path()).expect("learns host key");

        // 3. Subsequent connect without trusted fingerprint succeeds
        untrusted.verify_in_dir(&k1, dir.path()).expect("recognizes learned host key");

        // Add an alias on the same line + comment to verify preservation on key rotation
        let kh_path = dir.path().join("known_hosts");
        std::fs::write(
            &kh_path,
            format!("# comment\n[example.com]:2222,[alias.example.com]:2222 {KEY_1}\n"),
        )
        .unwrap();

        // 4. Changed host key without trusted fingerprint -> HOST_KEY_CHANGED:<fp2>
        assert_eq!(
            untrusted.verify_in_dir(&k2, dir.path()).unwrap_err(),
            format!("HOST_KEY_CHANGED:{fp2}")
        );

        // 5. Changed host key with confirmed fingerprint -> updates target and keeps alias
        let trusted2 = Verifier { host: "example.com".into(), port: 2222, trusted: Some(fp2) };
        trusted2.verify_in_dir(&k2, dir.path()).expect("replaces confirmed host key");

        let updated = std::fs::read_to_string(&kh_path).unwrap();
        assert!(updated.contains("# comment"));
        assert!(updated.contains(&format!("[alias.example.com]:2222 {KEY_1}")));
        assert!(updated.contains(&format!("[example.com]:2222 {KEY_2}")));
        untrusted.verify_in_dir(&k2, dir.path()).expect("recognizes replaced host key");
    }

    #[test]
    fn verifier_blocks_revoked_host_keys() {
        let dir = tempfile::tempdir().expect("tempdir");
        let k1 = sample_key(KEY_1);
        let fp1 = hex_sha256(&k1);

        // Standard OpenSSH format: `@revoked <hostnames> <algo> <base64> [comment]`
        std::fs::write(
            dir.path().join("known_hosts"),
            format!("@revoked * {KEY_1} compromised key\n"),
        )
        .unwrap();

        let verifier = Verifier { host: "example.com".into(), port: 22, trusted: Some(fp1.clone()) };
        let err = verifier.verify_in_dir(&k1, dir.path()).unwrap_err();
        assert_eq!(err, "Chave de servidor revogada.");

        // Tab-separated @revoked line is also blocked
        std::fs::write(
            dir.path().join("known_hosts"),
            format!("@revoked\texample.com\t{}\n", KEY_1.replace(' ', "\t")),
        )
        .unwrap();
        let err_tab = verifier.verify_in_dir(&k1, dir.path()).unwrap_err();
        assert_eq!(err_tab, "Chave de servidor revogada.");
    }
}
