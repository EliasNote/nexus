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
use tokio::{sync::Mutex, time::timeout};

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

fn credential_entry(
    host: &str,
    port: &str,
    username: &str,
    kind: &str,
) -> Result<keyring::Entry, String> {
    let normalized_port = port
        .trim()
        .parse::<u16>()
        .map(|value| value.to_string())
        .unwrap_or_else(|_| port.trim().to_string());
    keyring::Entry::new(
        "com.elias.nexus.ssh",
        &format!(
            "{}:{}:{}:{}",
            host.trim().to_lowercase(),
            normalized_port,
            username.trim(),
            kind
        ),
    )
    .map_err(|e| {
        format!(
            "Não foi possível acessar o gerenciador de credenciais: {}",
            e
        )
    })
}
fn read_credential(
    host: &str,
    port: &str,
    username: &str,
    kind: &str,
) -> Result<Option<String>, String> {
    match credential_entry(host, port, username, kind)?.get_password() {
        Ok(secret) => Ok(Some(secret)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(format!(
            "Não foi possível ler a credencial segura: {}",
            error
        )),
    }
}
#[tauri::command]
pub async fn save_ssh_secret(
    host: String,
    port: String,
    username: String,
    kind: String,
    secret: String,
) -> Result<(), String> {
    if !matches!(kind.as_str(), "password" | "key-passphrase") {
        return Err("Tipo de credencial inválido.".into());
    }
    credential_entry(&host, &port, &username, &kind)?
        .set_password(&secret)
        .map_err(|e| format!("Não foi possível salvar a credencial segura: {}", e))
}
#[tauri::command]
pub async fn delete_ssh_secret(
    host: String,
    port: String,
    username: String,
    kind: String,
) -> Result<(), String> {
    if !matches!(kind.as_str(), "password" | "key-passphrase") {
        return Err("Tipo de credencial inválido.".into());
    }
    match credential_entry(&host, &port, &username, &kind)?.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!(
            "Não foi possível remover a credencial segura: {}",
            e
        )),
    }
}
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const READ_WRITE_TIMEOUT: Duration = Duration::from_secs(15);
fn normalize_sftp_path(raw: &str) -> String {
    let mut cleaned = raw.trim().replace('\\', "/");
    while cleaned.contains("//") {
        cleaned = cleaned.replace("//", "/");
    }
    if cleaned.is_empty() || cleaned == "/" {
        return "/".to_string();
    }

    let bytes = cleaned.as_bytes();
    if bytes.len() >= 2
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes.len() == 2 || bytes[2] == b'/')
    {
        cleaned = format!("/{}", cleaned);
    }
    if cleaned.len() > 1 && cleaned.ends_with('/') {
        cleaned.pop();
    }
    cleaned
}
fn join_sftp_file_path(folder_path: &str, filename: &str) -> String {
    if folder_path.ends_with('/') {
        format!("{}{}", folder_path, filename)
    } else {
        format!("{}/{}", folder_path, filename)
    }
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn ssh_dir() -> Result<PathBuf, String> {
    std::env::home_dir()
        .map(|p| p.join(".ssh"))
        .ok_or_else(|| "Pasta pessoal indisponível.".into())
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
        Self(err(e))
    }
}

impl client::Handler for Verifier {
    type Error = HandshakeError;
    async fn check_server_key(
        &mut self,
        server: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let PublicKeyOrCertificate::PublicKey { key, .. } = server else {
            return Err(HandshakeError(
                "Certificado de host não configurado.".into(),
            ));
        };
        self.verify(key).map_err(HandshakeError)?;
        Ok(true)
    }
}

impl Verifier {
    fn verify(&self, key: &keys::PublicKey) -> Result<(), String> {
        let file = ssh_dir()?.join("known_hosts");
        let contents = match std::fs::read_to_string(&file) {
            Ok(s) => s,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
            Err(e) => return Err(err(e)),
        };
        let encoded = key.to_openssh().map_err(err)?;
        if contents.lines().any(|line| {
            line.starts_with("@revoked ")
                && line.split_whitespace().nth(3) == encoded.split_whitespace().nth(1)
        }) {
            return Err("Chave de servidor revogada.".into());
        }
        let known =
            keys::known_hosts::known_host_keys_path(&self.host, self.port, &file).map_err(err)?;
        if known.iter().any(|(_, k)| k.key_data() == key.key_data()) {
            return Ok(());
        }
        let fingerprint = key
            .fingerprint(HashAlg::Sha256)
            .as_bytes()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>();
        if self.trusted.as_deref() != Some(&fingerprint) {
            let reason = if known.is_empty() {
                "HOST_KEY_UNKNOWN"
            } else {
                "HOST_KEY_CHANGED"
            };
            return Err(format!("{reason}:{fingerprint}"));
        }
        if !known.iter().any(|(_, k)| k.algorithm() == key.algorithm()) {
            return keys::known_hosts::learn_known_hosts_path(&self.host, self.port, key, file)
                .map_err(err);
        }
        // Troca confirmada: preservar comentários, aliases e outros algoritmos.
        let name = if self.port == 22 {
            self.host.clone()
        } else {
            format!("[{}]:{}", self.host, self.port)
        };
        let mut tmp = tempfile::NamedTempFile::new_in(ssh_dir()?).map_err(err)?;
        for line in contents.lines() {
            let mut parts = line.split_whitespace();
            let names = parts.next().unwrap_or("");
            let algo = parts.next();
            let body = parts.next();
            let replace = known.iter().any(|(_, old)| {
                old.algorithm() == key.algorithm()
                    && old
                        .to_openssh()
                        .is_ok_and(|s| s.split_whitespace().nth(1) == body)
            });
            if replace && names.starts_with("|1|") {
                return Err(
                    "Atualize a entrada com hash no known_hosts após verificar a chave.".into(),
                );
            }
            if replace
                && algo == encoded.split_whitespace().next()
                && names.split(',').any(|n| n == name)
            {
                let rest = names
                    .split(',')
                    .filter(|n| *n != name)
                    .collect::<Vec<_>>()
                    .join(",");
                if !rest.is_empty() {
                    writeln!(tmp, "{rest}{}", &line[names.len()..]).map_err(err)?;
                }
            } else {
                writeln!(tmp, "{line}").map_err(err)?;
            }
        }
        writeln!(tmp, "{name} {encoded}").map_err(err)?;
        tmp.as_file().sync_all().map_err(err)?;
        if std::fs::read_to_string(&file).map_err(err)? != contents {
            return Err("known_hosts foi alterado. Tente novamente.".into());
        }
        tmp.persist(file).map_err(err)?;
        Ok(())
    }
}

async fn by_key(
    session: &mut Session,
    user: &str,
    path: PathBuf,
    phrase: Option<String>,
) -> Result<bool, String> {
    let key = tokio::task::spawn_blocking(move || {
        if !path.is_file() {
            return Err("Arquivo de chave privada não encontrado.".to_string());
        }
        keys::load_secret_key(path, phrase.as_deref()).map_err(|e| {
            format!(
                "Não foi possível abrir a chave privada. Confira a frase secreta e o formato. {e}"
            )
        })
    })
    .await
    .map_err(err)??;
    let hash = if key.algorithm().is_rsa() {
        session
            .best_supported_rsa_hash()
            .await
            .map_err(err)?
            .flatten()
    } else {
        None
    };
    Ok(session
        .authenticate_publickey(user, PrivateKeyWithHashAlg::new(Arc::new(key), hash))
        .await
        .map_err(err)?
        .success())
}

#[cfg(any(windows, unix))]
async fn by_agent(session: &mut Session, user: &str) -> Result<bool, String> {
    #[cfg(windows)]
    let mut agent = AgentClient::connect_named_pipe(r"\\.\pipe\openssh-ssh-agent")
        .await
        .map_err(err)?;
    #[cfg(unix)]
    let mut agent = AgentClient::connect_env().await.map_err(err)?;
    for id in agent.request_identities().await.map_err(err)? {
        let AgentIdentity::PublicKey { key, .. } = id else {
            continue;
        };
        let hash = if key.algorithm().is_rsa() {
            session
                .best_supported_rsa_hash()
                .await
                .map_err(err)?
                .flatten()
        } else {
            None
        };
        if session
            .authenticate_publickey_with(user, key, hash, &mut agent)
            .await
            .map_err(err)?
            .success()
        {
            return Ok(true);
        }
    }
    Ok(false)
}

async fn resolve_target_folder(sftp: &SftpSession, path: &str) -> Result<String, String> {
    let path = if path.trim().is_empty() || path.trim() == "." {
        let home = sftp.canonicalize(".").await.map_err(err)?;
        normalize_sftp_path(&home)
    } else {
        normalize_sftp_path(path)
    };
    if !sftp.metadata(path.as_str()).await.map_err(err)?.is_dir() {
        return Err("O caminho informado não é uma pasta.".into());
    }
    Ok(path)
}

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
    if !host
        .chars()
        .all(|c| c.is_alphanumeric() || ".-_:".contains(c))
    {
        return Err("Host SSH inválido.".into());
    }
    let user = username.trim();
    if user.is_empty() {
        return Err("Informe o usuário SSH.".into());
    }
    let mut guard = state.0.lock().await;
    // Uma falha de reconexão não pode deixar o cofre anterior acessível.
    guard.take();
    let verifier = Verifier {
        host: host.to_lowercase(),
        port: port_number,
        trusted: trusted_fingerprint,
    };
    let mut session = timeout(
        CONNECT_TIMEOUT,
        client::connect(
            Arc::new(client::Config::default()),
            (host, port_number),
            verifier,
        ),
    )
    .await
    .map_err(|_| "Tempo de conexão SSH esgotado.")?
    .map_err(|e| e.0)?;
    let password = password.filter(|p| !p.is_empty());
    let phrase = key_passphrase.filter(|p| !p.is_empty());
    let path = private_key_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let save = timeout(READ_WRITE_TIMEOUT, async {
        // Uma chave explícita nunca permite fallback para outra identidade.
        if let Some(path) = path {
            let secret = match &phrase {
                Some(p) => Some(p.clone()),
                None => read_credential(host, port, user, "key-passphrase")?,
            };
            if !by_key(&mut session, user, path.into(), secret).await? {
                return Err("O servidor recusou a chave selecionada.".to_string());
            }
            return Ok(phrase.map(|p| ("key-passphrase", p)));
        }
        if let Some(pass) = password {
            if !session
                .authenticate_password(user, pass.as_str())
                .await
                .map_err(err)?
                .success()
            {
                return Err("O servidor recusou a senha SSH.".into());
            }
            return Ok(Some(("password", pass)));
        }
        #[cfg(any(windows, unix))]
        if by_agent(&mut session, user).await.unwrap_or(false) {
            return Ok(None);
        }
        let dir = ssh_dir()?;
        for name in ["id_ed25519", "id_rsa"] {
            let path = dir.join(name);
            if path.is_file()
                && by_key(&mut session, user, path, None)
                    .await
                    .unwrap_or(false)
            {
                return Ok(None);
            }
        }
        if let Some(pass) = read_credential(host, port, user, "password")? {
            if session
                .authenticate_password(user, pass)
                .await
                .map_err(err)?
                .success()
            {
                return Ok(None);
            }
        }
        Err("Falha na autenticação. Verifique o agente SSH, a chave ou a senha.".into())
    })
    .await
    .map_err(|_| "Tempo de autenticação SSH esgotado.")??;
    let sftp = timeout(READ_WRITE_TIMEOUT, async {
        let channel = session.channel_open_session().await.map_err(err)?;
        channel.request_subsystem(true, "sftp").await.map_err(err)?;
        SftpSession::new(channel.into_stream()).await.map_err(err)
    })
    .await
    .map_err(|_| "Tempo de abertura do SFTP esgotado.")??;
    sftp.set_timeout(READ_WRITE_TIMEOUT.as_secs());
    let folder_path = resolve_target_folder(&sftp, &caminho).await?;
    if let Some((kind, secret)) = save {
        save_ssh_secret(host.into(), port.into(), user.into(), kind.into(), secret).await?;
    }
    *guard = Some(SshConnection {
        session,
        sftp,
        folder_path,
    });
    Ok(())
}

impl SshConnection {
    fn file(&self, filename: &str) -> Result<String, String> {
        if filename.is_empty()
            || filename.contains(['\\', '/', ':', '\0'])
            || matches!(filename, "." | "..")
        {
            return Err("Nome de arquivo inválido.".into());
        }
        Ok(join_sftp_file_path(&self.folder_path, filename))
    }
}

#[tauri::command]
pub async fn ssh_file_exists(state: State<'_, SshState>, filename: String) -> Result<bool, String> {
    let mut guard = state.0.lock().await;
    let conn = guard.as_mut().ok_or("Nenhuma sessão SSH ativa.")?;
    match conn.sftp.metadata(conn.file(&filename)?).await {
        Ok(m) => Ok(!m.is_dir()),
        Err(SftpError::Status(s)) if s.status_code == StatusCode::NoSuchFile => Ok(false),
        Err(e) => Err(err(e)),
    }
}

#[tauri::command]
pub async fn ssh_read_file(state: State<'_, SshState>, filename: String) -> Result<String, String> {
    let mut guard = state.0.lock().await;
    let conn = guard.as_mut().ok_or("Nenhuma sessão SSH ativa.")?;
    String::from_utf8(conn.sftp.read(conn.file(&filename)?).await.map_err(err)?).map_err(err)
}

#[tauri::command]
pub async fn ssh_write_file(
    state: State<'_, SshState>,
    filename: String,
    content: String,
) -> Result<(), String> {
    let mut guard = state.0.lock().await;
    let conn = guard.as_mut().ok_or("Nenhuma sessão SSH ativa.")?;
    conn.sftp
        .write(conn.file(&filename)?, content.as_bytes())
        .await
        .map_err(err)
}

#[tauri::command]
pub async fn ssh_delete_file(state: State<'_, SshState>, filename: String) -> Result<(), String> {
    let mut guard = state.0.lock().await;
    let conn = guard.as_mut().ok_or("Nenhuma sessão SSH ativa.")?;
    conn.sftp
        .remove_file(conn.file(&filename)?)
        .await
        .map_err(err)
}

#[tauri::command]
pub async fn disconnect_ssh(state: State<'_, SshState>) -> Result<(), String> {
    if let Some(old) = state.0.lock().await.take() {
        let _ = timeout(READ_WRITE_TIMEOUT, async {
            let _ = old.sftp.close().await;
            let _ = old
                .session
                .disconnect(Disconnect::ByApplication, "", "")
                .await;
        })
        .await;
    }
    Ok(())
}

#[tauri::command]
pub async fn ssh_list_dir(
    state: State<'_, SshState>,
    path: Option<String>,
) -> Result<Vec<SshEntry>, String> {
    let mut guard = state.0.lock().await;
    let conn = guard.as_mut().ok_or("Nenhuma sessão SSH ativa.")?;
    let target = match path {
        Some(p) if !p.trim().is_empty() => resolve_target_folder(&conn.sftp, &p).await?,
        _ => conn.folder_path.clone(),
    };
    let mut result = Vec::new();
    for entry in conn.sftp.read_dir(target).await.map_err(err)? {
        let name = entry.file_name();
        if name.is_empty() || matches!(name.as_str(), "." | "..") {
            continue;
        }
        let meta = entry.metadata();
        let is_dir = if meta.is_symlink() {
            conn.sftp
                .metadata(entry.path())
                .await
                .is_ok_and(|m| m.is_dir())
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
    let mut guard = state.0.lock().await;
    let conn = guard.as_mut().ok_or("Nenhuma sessão SSH ativa.")?;
    conn.folder_path = resolve_target_folder(&conn.sftp, &path).await?;
    Ok(())
}

#[tauri::command]
pub async fn ssh_home_dir(state: State<'_, SshState>) -> Result<String, String> {
    let mut guard = state.0.lock().await;
    let conn = guard.as_mut().ok_or("Nenhuma sessão SSH ativa.")?;
    resolve_target_folder(&conn.sftp, ".").await
}
