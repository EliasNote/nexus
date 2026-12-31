use russh::{
    client,
    keys::{
        self,
        agent::{client::AgentClient, AgentIdentity},
        HashAlg, PrivateKeyWithHashAlg, PublicKeyOrCertificate,
    },
    ChannelMsg, Disconnect,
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
const WSL_DETECT_TIMEOUT: Duration = Duration::from_secs(4);
const KEEPALIVE_INTERVAL: Duration = Duration::from_secs(30);
const MAX_EXEC_OUTPUT_BYTES: usize = 16 * 1024;
const MAX_WSL_READ_BYTES: usize = 64 * 1024 * 1024;

#[derive(Serialize, Clone, Debug)]
pub struct SshEntry {
    pub name: String,
    pub is_dir: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WslDistroInfo {
    pub name: String,
    pub home_path: Option<String>,
}

type Session = client::Handle<Verifier>;

pub struct SshConnection {
    session: Session,
    sftp: SftpSession,
    pub folder_path: String,
    wsl_distros: Option<Vec<WslDistroInfo>>,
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

fn wsl_host_segment(segment: &str) -> Option<&'static str> {
    if segment.eq_ignore_ascii_case("wsl.localhost") {
        Some("wsl.localhost")
    } else if segment.eq_ignore_ascii_case("wsl$") {
        Some("wsl$")
    } else {
        None
    }
}

fn is_wsl_unc_root(path: &str) -> bool {
    matches!(path, "//wsl.localhost" | "//wsl$")
}

fn split_wsl_unc_path(normalized: &str) -> Result<Option<(&str, String)>, String> {
    let Some(rest) = normalized
        .strip_prefix("//wsl.localhost/")
        .or_else(|| normalized.strip_prefix("//wsl$/"))
    else {
        return Ok(None);
    };

    let (distro, subpath) = match rest.split_once('/') {
        Some((d, sub)) => (d, format!("/{sub}")),
        None => (rest, "/".to_string()),
    };

    if !is_valid_wsl_distro_name(distro) {
        return Err("Distribuição WSL inválida.".into());
    }
    if subpath.contains('\0') {
        return Err("Caminho WSL inválido.".into());
    }

    Ok(Some((distro, subpath)))
}

fn sh_quote(value: &str) -> Result<String, String> {
    if value.contains('\0') {
        return Err("Caminho inválido.".into());
    }
    Ok(format!("'{}'", value.replace('\'', "'\\''")))
}

fn encode_base64_lines(data: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    if data.is_empty() {
        return String::new();
    }

    let raw_b64_len = data.len().div_ceil(3) * 4;
    let mut out = String::with_capacity(raw_b64_len + raw_b64_len / 76 + 2);
    let mut col = 0usize;
    let mut push_char = |ch: char| {
        if col == 76 {
            out.push('\n');
            col = 0;
        }
        out.push(ch);
        col += 1;
    };

    for chunk in data.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
        let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
        let triple = (b0 << 16) | (b1 << 8) | b2;

        push_char(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        push_char(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            push_char(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            push_char('=');
        }
        if chunk.len() > 2 {
            push_char(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            push_char('=');
        }
    }

    out
}

fn validate_entry_name(name: &str) -> Result<(), String> {
    if name.is_empty()
        || name.contains(['\\', '/', ':', '\0'])
        || name.chars().any(char::is_control)
        || matches!(name, "." | "..")
    {
        return Err("Nome inválido. Evite caracteres como /, \\ ou :.".into());
    }
    Ok(())
}

fn validate_vault_filename(filename: &str) -> Result<(), String> {
    if filename.is_empty()
        || filename.contains(['\\', '/', ':', '\0'])
        || matches!(filename, "." | "..")
    {
        return Err("Nome de arquivo inválido.".into());
    }
    Ok(())
}

fn join_sftp_entry(parent_dir: &str, name: &str) -> Result<String, String> {
    validate_entry_name(name)?;
    let folder = parent_dir.strip_suffix('/').unwrap_or(parent_dir);
    Ok(if folder.is_empty() {
        format!("/{name}")
    } else {
        format!("{folder}/{name}")
    })
}

fn join_linux_file(linux_dir: &str, filename: &str) -> Result<String, String> {
    validate_vault_filename(filename)?;
    let folder = linux_dir.strip_suffix('/').unwrap_or(linux_dir);
    Ok(format!("{folder}/{filename}"))
}

fn join_linux_entry(linux_dir: &str, name: &str) -> Result<String, String> {
    validate_entry_name(name)?;
    let folder = linux_dir.strip_suffix('/').unwrap_or(linux_dir);
    Ok(format!("{folder}/{name}"))
}

async fn wsl_exec_script(
    session: &Session,
    distro: &str,
    script: &[u8],
    max_stdout: usize,
) -> Result<(u32, Vec<u8>, String), String> {
    if !is_valid_wsl_distro_name(distro) {
        return Err("Distribuição WSL inválida.".into());
    }

    let cmd = format!("wsl.exe -d {distro} -e sh -s");
    timeout(READ_WRITE_TIMEOUT, async {
        let channel = session.channel_open_session().await.map_err(error_message)?;
        channel.exec(true, cmd.as_str()).await.map_err(error_message)?;
        let (mut rx, tx) = channel.split();

        let send_fut = async {
            tx.data(script).await.map_err(error_message)?;
            tx.eof().await.map_err(error_message)
        };

        let recv_fut = async {
            let mut stdout = Vec::new();
            let mut stderr = Vec::new();
            let mut exit_status = None;
            let mut saw_eof = false;
            let mut overflowed = false;

            while let Some(msg) = rx.wait().await {
                match msg {
                    ChannelMsg::Data { data } => {
                        if stdout.len().saturating_add(data.len()) > max_stdout {
                            overflowed = true;
                        } else {
                            stdout.extend_from_slice(&data);
                        }
                    }
                    ChannelMsg::ExtendedData { data, .. } => {
                        let rem = MAX_EXEC_OUTPUT_BYTES.saturating_sub(stderr.len());
                        stderr.extend_from_slice(&data[..data.len().min(rem)]);
                    }
                    ChannelMsg::Eof => {
                        saw_eof = true;
                        if exit_status.is_some() {
                            break;
                        }
                    }
                    ChannelMsg::ExitStatus { exit_status: code } => {
                        exit_status = Some(code);
                        if saw_eof {
                            break;
                        }
                    }
                    ChannelMsg::Close => break,
                    _ => {}
                }
            }
            let _ = tx.close().await;
            if overflowed {
                return Err("A resposta da distribuição WSL excedeu o limite permitido.".to_string());
            }
            let err_source = if !stderr.is_empty() { &stderr } else { &stdout };
            let err_text = decode_wsl_output(err_source).trim().to_string();
            Ok((exit_status.unwrap_or(1), stdout, err_text))
        };

        let (send_res, recv_res) = tokio::join!(send_fut, recv_fut);
        let result = recv_res?;
        if result.0 == 0 {
            send_res?;
        }
        Ok(result)
    })
    .await
    .map_err(|_| "Tempo de operação no WSL esgotado.".to_string())?
}

fn wsl_error_from_exit(code: u32, detail: &str, fallback: &str) -> String {
    match code {
        20 => "O caminho informado não é uma pasta.".into(),
        21 => "Arquivo ou pasta não encontrado na distribuição WSL.".into(),
        22 => "O tamanho do arquivo temporário não corresponde aos dados enviados.".into(),
        23 => "Já existe um arquivo ou pasta com esse nome.".into(),
        24 => "A pasta não está vazia. Remova os itens internos antes de excluí-la.".into(),
        25 => "Sem permissão de escrita nesta pasta. No Linux/WSL, escolha uma pasta do seu usuário (ex.: /home/usuario).".into(),
        _ if detail.to_ascii_lowercase().contains("permission denied") => {
            "Sem permissão de escrita nesta pasta. No Linux/WSL, escolha uma pasta do seu usuário (ex.: /home/usuario).".into()
        }
        _ if !detail.is_empty() => detail.to_string(),
        _ => fallback.into(),
    }
}

async fn wsl_verify_dir(
    session: &Session,
    distro: &str,
    linux_path: &str,
    require_writable: bool,
) -> Result<(), String> {
    let quoted = sh_quote(linux_path)?;
    let write_check = if require_writable {
        format!("[ -w {quoted} ] || exit 25\n")
    } else {
        String::new()
    };
    let script = format!(
        "if [ ! -d {quoted} ]; then\n\
           if [ -e {quoted} ] || [ -L {quoted} ]; then exit 20; else exit 21; fi\n\
         fi\n\
         {write_check}"
    );
    let (code, _, detail) =
        wsl_exec_script(session, distro, script.as_bytes(), MAX_EXEC_OUTPUT_BYTES).await?;
    if code == 0 {
        Ok(())
    } else {
        Err(wsl_error_from_exit(
            code,
            &detail,
            "Não foi possível acessar a pasta na distribuição WSL.",
        ))
    }
}

async fn wsl_list_dir_entries(
    session: &Session,
    distro: &str,
    linux_path: &str,
) -> Result<Vec<SshEntry>, String> {
    let quoted = sh_quote(linux_path)?;
    let script = format!(
        "set -eu\n\
         dir={quoted}\n\
         if [ ! -d \"$dir\" ]; then\n\
           if [ -e \"$dir\" ] || [ -L \"$dir\" ]; then exit 20; else exit 21; fi\n\
         fi\n\
         cd \"$dir\"\n\
         for f in .* *; do\n\
           [ \"$f\" = \".\" ] || [ \"$f\" = \"..\" ] && continue\n\
           [ -e \"$f\" ] || [ -L \"$f\" ] || continue\n\
           if [ -d \"$f\" ]; then\n\
             printf 'D\\t%s\\0' \"$f\"\n\
           else\n\
             printf 'F\\t%s\\0' \"$f\"\n\
           fi\n\
         done\n"
    );
    let (code, stdout, detail) =
        wsl_exec_script(session, distro, script.as_bytes(), 4 * 1024 * 1024).await?;
    if code != 0 {
        return Err(wsl_error_from_exit(
            code,
            &detail,
            "Não foi possível listar a pasta na distribuição WSL.",
        ));
    }

    let mut entries = Vec::new();
    for record in stdout.split(|&b| b == 0) {
        if record.is_empty() {
            continue;
        }
        let Some((kind, raw_name)) = record.split_first() else {
            continue;
        };
        let Some(name_bytes) = raw_name.strip_prefix(b"\t") else {
            continue;
        };
        let name = String::from_utf8_lossy(name_bytes).into_owned();
        if name.is_empty() || matches!(name.as_str(), "." | "..") {
            continue;
        }
        entries.push(SshEntry { name, is_dir: *kind == b'D' });
    }
    entries.sort_by_key(|e| (!e.is_dir, e.name.to_lowercase()));
    Ok(entries)
}

async fn wsl_write_atomic(
    session: &Session,
    distro: &str,
    linux_dir: &str,
    filename: &str,
    data: &[u8],
) -> Result<(), String> {
    use std::hash::{BuildHasher, RandomState};

    let target = join_linux_file(linux_dir, filename)?;
    let nonce = RandomState::new().hash_one((std::process::id(), std::time::SystemTime::now()));
    let tmp = join_linux_file(linux_dir, &format!(".nexus-{nonce:016x}.tmp"))?;
    let q_dir = sh_quote(linux_dir)?;
    let q_tmp = sh_quote(&tmp)?;
    let q_dst = sh_quote(&target)?;
    let encoded = encode_base64_lines(data);
    let expected_len = data.len();

    let script = if encoded.is_empty() {
        format!(
            "set -euC\n\
             umask 077\n\
             dir={q_dir}\n\
             tmp={q_tmp}\n\
             dst={q_dst}\n\
             [ -d \"$dir\" ] || exit 21\n\
             [ -w \"$dir\" ] || exit 25\n\
             : > \"$tmp\"\n\
             sync \"$tmp\" 2>/dev/null || sync 2>/dev/null || true\n\
             mv -f \"$tmp\" \"$dst\"\n"
        )
    } else {
        format!(
            "set -euC\n\
             umask 077\n\
             dir={q_dir}\n\
             tmp={q_tmp}\n\
             dst={q_dst}\n\
             [ -d \"$dir\" ] || exit 21\n\
             [ -w \"$dir\" ] || exit 25\n\
             if ! base64 -d > \"$tmp\" <<'__NEXUS_WSL_B64__'\n\
             {encoded}\n\
             __NEXUS_WSL_B64__\n\
             then\n\
               rm -f \"$tmp\"\n\
               exit 1\n\
             fi\n\
             size=$(wc -c < \"$tmp\")\n\
             if [ \"$size\" -ne {expected_len} ]; then\n\
               rm -f \"$tmp\"\n\
               exit 22\n\
             fi\n\
             sync \"$tmp\" 2>/dev/null || sync 2>/dev/null || true\n\
             if ! mv -f \"$tmp\" \"$dst\"; then\n\
               rm -f \"$tmp\"\n\
               exit 1\n\
             fi\n"
        )
    };

    let (code, _, detail) =
        wsl_exec_script(session, distro, script.as_bytes(), MAX_EXEC_OUTPUT_BYTES).await?;
    if code == 0 {
        Ok(())
    } else {
        Err(wsl_error_from_exit(
            code,
            &detail,
            "Falha ao gravar o cofre na distribuição WSL.",
        ))
    }
}

fn is_windows_sftp_path(path: &str) -> bool {
    let normalized = normalize_sftp_path(path);
    if normalized.starts_with("//wsl.localhost") || normalized.starts_with("//wsl$") {
        return true;
    }
    let bytes = normalized.as_bytes();
    bytes.len() >= 3 && bytes[0] == b'/' && bytes[1].is_ascii_alphabetic() && bytes[2] == b':'
}

fn normalize_sftp_path(raw: &str) -> String {
    let replaced = raw.trim().replace('\\', "/");
    let segments: Vec<&str> = replaced.split('/').filter(|s| !s.is_empty()).collect();
    let Some((&first, rest)) = segments.split_first() else {
        return "/".to_string();
    };

    if let Some(wsl_host) = wsl_host_segment(first) {
        return if rest.is_empty() {
            format!("//{wsl_host}")
        } else {
            format!("//{wsl_host}/{}", rest.join("/"))
        };
    }

    format!("/{}", segments.join("/"))
}

fn normalize_local_private_key_path(raw: &str) -> PathBuf {
    #[cfg(windows)]
    {
        let sftp_like = normalize_sftp_path(raw);
        if sftp_like.starts_with("//wsl.localhost/") || sftp_like.starts_with("//wsl$/") {
            return PathBuf::from(sftp_like.replace('/', "\\"));
        }
    }
    PathBuf::from(raw)
}

fn decode_wsl_output(bytes: &[u8]) -> String {
    if bytes.is_empty() {
        return String::new();
    }
    let body = bytes.strip_prefix(&[0xFF, 0xFE]).unwrap_or(bytes);
    let looks_utf16le = bytes.starts_with(&[0xFF, 0xFE])
        || (body.len() >= 2 && body.chunks_exact(2).take(32).any(|pair| pair[1] == 0));
    if looks_utf16le {
        let units: Vec<u16> = body
            .chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        String::from_utf16_lossy(&units)
    } else {
        String::from_utf8_lossy(bytes).into_owned()
    }
}

fn is_valid_wsl_distro_name(name: &str) -> bool {
    !name.is_empty()
        && !matches!(name, "." | "..")
        && name
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

fn is_utility_wsl_distro(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.starts_with("docker-desktop") || lower.starts_with("rancher-desktop")
}

fn parse_wsl_list_output(bytes: &[u8]) -> Vec<String> {
    let decoded = decode_wsl_output(bytes);
    let mut distros: Vec<String> = Vec::new();
    for raw_line in decoded.lines() {
        let trimmed =
            raw_line.trim_matches(|c: char| c.is_whitespace() || c == '\0' || c == '\u{feff}');
        if !is_valid_wsl_distro_name(trimmed) {
            continue;
        }
        if !distros.iter().any(|existing| existing.eq_ignore_ascii_case(trimmed)) {
            distros.push(trimmed.to_string());
        }
    }
    distros.sort_by_key(|d| (is_utility_wsl_distro(d), d.to_ascii_lowercase()));
    distros
}

async fn detect_wsl_distro_home(session: &Session, distro: &str) -> Option<String> {
    let script = b"cd ~ 2>/dev/null && [ -d . ] && [ -w . ] && pwd\n";
    let (code, stdout, _) = timeout(
        WSL_DETECT_TIMEOUT,
        wsl_exec_script(session, distro, script, 1024),
    )
    .await
    .ok()?
    .ok()?;
    if code != 0 {
        return None;
    }
    let linux_home = String::from_utf8(stdout).ok()?;
    let trimmed = linux_home.trim();
    if trimmed.is_empty() || !trimmed.starts_with('/') || trimmed == "/" {
        return None;
    }
    Some(normalize_sftp_path(&format!(
        "//wsl.localhost/{distro}{trimmed}"
    )))
}

async fn detect_remote_wsl_distros(
    session: &Session,
    sftp: &SftpSession,
    folder_path: &str,
) -> Vec<WslDistroInfo> {
    let is_windows = is_windows_sftp_path(folder_path)
        || sftp
            .canonicalize(".")
            .await
            .ok()
            .is_some_and(|home| is_windows_sftp_path(&home));
    if !is_windows {
        return Vec::new();
    }

    let probe = timeout(WSL_DETECT_TIMEOUT, async {
        let mut channel = session.channel_open_session().await.ok()?;
        channel.exec(true, "wsl.exe -l -q").await.ok()?;
        let mut stdout = Vec::new();
        let mut exit_status = None;
        let mut saw_eof = false;
        while let Some(msg) = channel.wait().await {
            match msg {
                ChannelMsg::Data { data } => {
                    let remaining = MAX_EXEC_OUTPUT_BYTES.saturating_sub(stdout.len());
                    stdout.extend_from_slice(&data[..data.len().min(remaining)]);
                }
                ChannelMsg::Eof => {
                    saw_eof = true;
                    if exit_status.is_some() {
                        break;
                    }
                }
                ChannelMsg::ExitStatus { exit_status: code } => {
                    exit_status = Some(code);
                    if saw_eof {
                        break;
                    }
                }
                ChannelMsg::Close => break,
                _ => {}
            }
        }
        let _ = channel.close().await;
        if exit_status == Some(0) {
            Some(parse_wsl_list_output(&stdout))
        } else {
            Some(Vec::new())
        }
    })
    .await;

    let names = probe.ok().flatten().unwrap_or_default();
    let mut infos = Vec::with_capacity(names.len());
    let mut probed_homes = 0usize;
    for name in names {
        let home_path = if !is_utility_wsl_distro(&name) && probed_homes < 3 {
            probed_homes += 1;
            detect_wsl_distro_home(session, &name).await
        } else {
            None
        };
        infos.push(WslDistroInfo { name, home_path });
    }
    infos
}

impl SshConnection {
    async fn ensure_wsl_distros(&mut self) -> Vec<WslDistroInfo> {
        if let Some(existing) = &self.wsl_distros {
            return existing.clone();
        }
        let detected =
            detect_remote_wsl_distros(&self.session, &self.sftp, &self.folder_path).await;
        self.wsl_distros = Some(detected.clone());
        detected
    }
}

async fn verify_sftp_dir_writable(sftp: &SftpSession, folder_path: &str) -> Result<(), String> {
    use russh_sftp::protocol::{FileAttributes, OpenFlags};
    use std::hash::{BuildHasher, RandomState};

    let nonce = RandomState::new().hash_one((std::process::id(), std::time::SystemTime::now()));
    let folder = folder_path.strip_suffix('/').unwrap_or(folder_path);
    let probe_path = if folder.is_empty() {
        format!("/.nexus-perm-{nonce:016x}.tmp")
    } else {
        format!("{folder}/.nexus-perm-{nonce:016x}.tmp")
    };

    let mut attrs = FileAttributes::empty();
    attrs.permissions = Some(0o600);
    let flags = OpenFlags::CREATE | OpenFlags::EXCLUDE | OpenFlags::WRITE;
    match sftp
        .open_with_flags_and_attributes(probe_path.as_str(), flags, attrs)
        .await
    {
        Ok(file) => {
            let _ = file.close().await;
            let _ = sftp.remove_file(probe_path).await;
            Ok(())
        }
        Err(SftpError::Status(s)) if s.status_code == StatusCode::PermissionDenied => Err(
            "Sem permissão de escrita nesta pasta. Escolha uma pasta onde seu usuário possa salvar o cofre."
                .into(),
        ),
        Err(e) => Err(format!(
            "Sem permissão de escrita nesta pasta ({e}). Escolha outra pasta para o cofre."
        )),
    }
}

async fn resolve_target_folder(
    session: &Session,
    sftp: &SftpSession,
    path: &str,
    require_writable: bool,
) -> Result<String, String> {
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

    if is_wsl_unc_root(&path) {
        return Err(
            "Selecione uma distribuição WSL (ex.: //wsl.localhost/Ubuntu/home/usuario).".into(),
        );
    }

    if let Some((distro, linux_path)) = split_wsl_unc_path(&path)? {
        wsl_verify_dir(session, distro, &linux_path, require_writable).await?;
        return Ok(path);
    }

    let attrs = sftp.metadata(path.as_str()).await.map_err(error_message)?;
    if !attrs.is_dir() {
        return Err("O caminho informado não é uma pasta.".into());
    }
    if require_writable {
        verify_sftp_dir_writable(sftp, &path).await?;
    }
    Ok(path)
}

impl SshConnection {
    fn file_path(&self, filename: &str) -> Result<String, String> {
        validate_vault_filename(filename)?;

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
                authenticate_key(session, user, normalize_local_private_key_path(path), secret)
                    .await?;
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

    let folder_path = resolve_target_folder(&session, &sftp, &caminho, false).await?;
    if let Some((kind, secret)) = credential {
        save_ssh_secret(host, port, username, kind.into(), secret).await?;
    }
    *guard = Some(SshConnection { session, sftp, folder_path, wsl_distros: None });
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
    if let Some((distro, linux_dir)) = split_wsl_unc_path(&conn.folder_path)? {
        let target = join_linux_file(&linux_dir, &filename)?;
        let q_target = sh_quote(&target)?;
        let script = format!(
            "if [ -e {q_target} ] && [ ! -d {q_target} ]; then printf '1'; else printf '0'; fi\n"
        );
        let (code, stdout, detail) =
            wsl_exec_script(&conn.session, distro, script.as_bytes(), MAX_EXEC_OUTPUT_BYTES)
                .await?;
        if code != 0 {
            return Err(wsl_error_from_exit(
                code,
                &detail,
                "Não foi possível verificar o arquivo na distribuição WSL.",
            ));
        }
        return Ok(stdout == b"1");
    }

    match conn.sftp.metadata(conn.file_path(&filename)?).await {
        Ok(m) => Ok(!m.is_dir()),
        Err(SftpError::Status(s)) if s.status_code == StatusCode::NoSuchFile => Ok(false),
        Err(e) => Err(error_message(e)),
    }
}

#[tauri::command]
pub async fn ssh_read_file(state: State<'_, SshState>, filename: String) -> Result<String, String> {
    let conn = state.active_connection().await?;
    if let Some((distro, linux_dir)) = split_wsl_unc_path(&conn.folder_path)? {
        let target = join_linux_file(&linux_dir, &filename)?;
        let q_target = sh_quote(&target)?;
        let script = format!(
            "set -eu\n\
             f={q_target}\n\
             if [ -d \"$f\" ]; then exit 20; fi\n\
             [ -f \"$f\" ] || exit 21\n\
             cat \"$f\"\n"
        );
        let (code, stdout, detail) =
            wsl_exec_script(&conn.session, distro, script.as_bytes(), MAX_WSL_READ_BYTES).await?;
        if code != 0 {
            return Err(wsl_error_from_exit(
                code,
                &detail,
                "Não foi possível ler o arquivo na distribuição WSL.",
            ));
        }
        return String::from_utf8(stdout).map_err(error_message);
    }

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
    if let Some((distro, linux_dir)) = split_wsl_unc_path(&conn.folder_path)? {
        return wsl_write_atomic(&conn.session, distro, &linux_dir, &filename, content.as_bytes())
            .await;
    }
    write_atomic(&conn, &filename, content.as_bytes()).await
}

#[tauri::command]
pub async fn ssh_delete_file(state: State<'_, SshState>, filename: String) -> Result<(), String> {
    let conn = state.active_connection().await?;
    if let Some((distro, linux_dir)) = split_wsl_unc_path(&conn.folder_path)? {
        let target = join_linux_file(&linux_dir, &filename)?;
        let q_target = sh_quote(&target)?;
        let script = format!(
            "set -eu\n\
             f={q_target}\n\
             [ -e \"$f\" ] || [ -L \"$f\" ] || exit 21\n\
             [ ! -d \"$f\" ] || exit 20\n\
             rm -f \"$f\"\n"
        );
        let (code, _, detail) =
            wsl_exec_script(&conn.session, distro, script.as_bytes(), MAX_EXEC_OUTPUT_BYTES)
                .await?;
        return if code == 0 {
            Ok(())
        } else {
            Err(wsl_error_from_exit(
                code,
                &detail,
                "Não foi possível remover o arquivo na distribuição WSL.",
            ))
        };
    }
    conn.sftp.remove_file(conn.file_path(&filename)?).await.map_err(error_message)
}

#[tauri::command]
pub async fn ssh_list_dir(state: State<'_, SshState>, path: Option<String>) -> Result<Vec<SshEntry>, String> {
    let mut conn = state.active_connection().await?;
    let candidate = match path {
        Some(ref p) if !p.trim().is_empty() => normalize_sftp_path(p),
        _ => conn.folder_path.clone(),
    };
    if is_wsl_unc_root(&candidate) {
        return Ok(conn
            .ensure_wsl_distros()
            .await
            .into_iter()
            .map(|info| SshEntry { name: info.name, is_dir: true })
            .collect());
    }
    if let Some((distro, linux_path)) = split_wsl_unc_path(&candidate)? {
        return wsl_list_dir_entries(&conn.session, distro, &linux_path).await;
    }

    let target = match path {
        Some(p) if !p.trim().is_empty() => {
            resolve_target_folder(&conn.session, &conn.sftp, &p, false).await?
        }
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
pub async fn ssh_wsl_distros(state: State<'_, SshState>) -> Result<Vec<WslDistroInfo>, String> {
    let mut conn = state.active_connection().await?;
    Ok(conn.ensure_wsl_distros().await)
}

#[tauri::command]
pub async fn ssh_set_path(state: State<'_, SshState>, path: String) -> Result<(), String> {
    let mut conn = state.active_connection().await?;
    conn.folder_path = resolve_target_folder(&conn.session, &conn.sftp, &path, true).await?;
    Ok(())
}

#[tauri::command]
pub async fn ssh_home_dir(state: State<'_, SshState>) -> Result<String, String> {
    let conn = state.active_connection().await?;
    resolve_target_folder(&conn.session, &conn.sftp, ".", false).await
}

#[tauri::command]
pub async fn ssh_create_dir(
    state: State<'_, SshState>,
    parent_path: String,
    name: String,
) -> Result<String, String> {
    let trimmed_name = name.trim();
    validate_entry_name(trimmed_name)?;

    let conn = state.active_connection().await?;
    let parent = if parent_path.trim().is_empty() {
        conn.folder_path.clone()
    } else {
        normalize_sftp_path(&parent_path)
    };

    if is_wsl_unc_root(&parent) {
        return Err(
            "Entre em uma distribuição WSL antes de criar uma nova pasta.".into(),
        );
    }

    if let Some((distro, linux_parent)) = split_wsl_unc_path(&parent)? {
        let target = join_linux_entry(&linux_parent, trimmed_name)?;
        let q_parent = sh_quote(&linux_parent)?;
        let q_target = sh_quote(&target)?;
        let script = format!(
            "set -eu\n\
             p={q_parent}\n\
             t={q_target}\n\
             [ -d \"$p\" ] || exit 21\n\
             [ -w \"$p\" ] || exit 25\n\
             if [ -e \"$t\" ] || [ -L \"$t\" ]; then exit 23; fi\n\
             mkdir \"$t\"\n"
        );
        let (code, _, detail) =
            wsl_exec_script(&conn.session, distro, script.as_bytes(), MAX_EXEC_OUTPUT_BYTES)
                .await?;
        if code != 0 {
            return Err(wsl_error_from_exit(
                code,
                &detail,
                "Não foi possível criar a pasta na distribuição WSL.",
            ));
        }
        return join_sftp_entry(&parent, trimmed_name);
    }

    let resolved_parent =
        resolve_target_folder(&conn.session, &conn.sftp, &parent, false).await?;
    let full_path = join_sftp_entry(&resolved_parent, trimmed_name)?;
    if conn
        .sftp
        .try_exists(full_path.as_str())
        .await
        .map_err(error_message)?
    {
        return Err("Já existe um arquivo ou pasta com esse nome.".into());
    }
    conn.sftp
        .create_dir(full_path.as_str())
        .await
        .map_err(error_message)?;
    Ok(full_path)
}

#[tauri::command]
pub async fn ssh_rename_entry(
    state: State<'_, SshState>,
    parent_path: String,
    old_name: String,
    new_name: String,
) -> Result<String, String> {
    validate_entry_name(&old_name)?;
    let trimmed_new = new_name.trim();
    validate_entry_name(trimmed_new)?;
    if old_name == trimmed_new {
        return Err("Informe um nome diferente do atual.".into());
    }

    let conn = state.active_connection().await?;
    let parent = if parent_path.trim().is_empty() {
        conn.folder_path.clone()
    } else {
        normalize_sftp_path(&parent_path)
    };

    if is_wsl_unc_root(&parent) {
        return Err("Não é possível renomear distribuições WSL.".into());
    }

    if let Some((distro, linux_parent)) = split_wsl_unc_path(&parent)? {
        let src = join_linux_entry(&linux_parent, &old_name)?;
        let dst = join_linux_entry(&linux_parent, trimmed_new)?;
        let q_parent = sh_quote(&linux_parent)?;
        let q_src = sh_quote(&src)?;
        let q_dst = sh_quote(&dst)?;
        let script = format!(
            "set -eu\n\
             p={q_parent}\n\
             src={q_src}\n\
             dst={q_dst}\n\
             [ -e \"$src\" ] || [ -L \"$src\" ] || exit 21\n\
             [ -w \"$p\" ] || exit 25\n\
             if [ -e \"$dst\" ] || [ -L \"$dst\" ]; then exit 23; fi\n\
             mv \"$src\" \"$dst\"\n"
        );
        let (code, _, detail) =
            wsl_exec_script(&conn.session, distro, script.as_bytes(), MAX_EXEC_OUTPUT_BYTES)
                .await?;
        if code != 0 {
            return Err(wsl_error_from_exit(
                code,
                &detail,
                "Não foi possível renomear o item na distribuição WSL.",
            ));
        }
        return Ok(trimmed_new.to_string());
    }

    let resolved_parent =
        resolve_target_folder(&conn.session, &conn.sftp, &parent, false).await?;
    let old_full = join_sftp_entry(&resolved_parent, &old_name)?;
    let new_full = join_sftp_entry(&resolved_parent, trimmed_new)?;
    if conn
        .sftp
        .try_exists(new_full.as_str())
        .await
        .map_err(error_message)?
    {
        return Err("Já existe um arquivo ou pasta com esse nome.".into());
    }
    conn.sftp
        .rename(old_full.as_str(), new_full.as_str())
        .await
        .map_err(error_message)?;
    Ok(trimmed_new.to_string())
}

#[tauri::command]
pub async fn ssh_delete_entry(
    state: State<'_, SshState>,
    parent_path: String,
    name: String,
    is_dir: bool,
) -> Result<(), String> {
    validate_entry_name(&name)?;

    let conn = state.active_connection().await?;
    let parent = if parent_path.trim().is_empty() {
        conn.folder_path.clone()
    } else {
        normalize_sftp_path(&parent_path)
    };

    if is_wsl_unc_root(&parent) {
        return Err("Não é possível excluir distribuições WSL.".into());
    }

    if let Some((distro, linux_parent)) = split_wsl_unc_path(&parent)? {
        let target = join_linux_entry(&linux_parent, &name)?;
        let q_parent = sh_quote(&linux_parent)?;
        let q_target = sh_quote(&target)?;
        let script = if is_dir {
            format!(
                "set -eu\n\
                 p={q_parent}\n\
                 t={q_target}\n\
                 [ -e \"$t\" ] || [ -L \"$t\" ] || exit 21\n\
                 [ -w \"$p\" ] || exit 25\n\
                 if [ -L \"$t\" ]; then rm -f \"$t\"; exit 0; fi\n\
                 [ -d \"$t\" ] || exit 20\n\
                 for f in \"$t\"/.* \"$t\"/*; do\n\
                   base=${{f##*/}}\n\
                   [ \"$base\" = \".\" ] || [ \"$base\" = \"..\" ] && continue\n\
                   if [ -e \"$f\" ] || [ -L \"$f\" ]; then exit 24; fi\n\
                 done\n\
                 rmdir \"$t\"\n"
            )
        } else {
            format!(
                "set -eu\n\
                 p={q_parent}\n\
                 t={q_target}\n\
                 [ -e \"$t\" ] || [ -L \"$t\" ] || exit 21\n\
                 [ -w \"$p\" ] || exit 25\n\
                 if [ ! -L \"$t\" ] && [ -d \"$t\" ]; then exit 20; fi\n\
                 rm -f \"$t\"\n"
            )
        };
        let (code, _, detail) =
            wsl_exec_script(&conn.session, distro, script.as_bytes(), MAX_EXEC_OUTPUT_BYTES)
                .await?;
        return if code == 0 {
            Ok(())
        } else {
            Err(wsl_error_from_exit(
                code,
                &detail,
                "Não foi possível excluir o item na distribuição WSL.",
            ))
        };
    }

    let resolved_parent =
        resolve_target_folder(&conn.session, &conn.sftp, &parent, false).await?;
    let full_path = join_sftp_entry(&resolved_parent, &name)?;
    if is_dir {
        let mut children = conn
            .sftp
            .read_dir(full_path.as_str())
            .await
            .map_err(error_message)?;
        if children.any(|e| {
            let n = e.file_name();
            !n.is_empty() && !matches!(n.as_str(), "." | "..")
        }) {
            return Err(
                "A pasta não está vazia. Remova os itens internos antes de excluí-la.".into(),
            );
        }
        conn.sftp
            .remove_dir(full_path.as_str())
            .await
            .map_err(error_message)
    } else {
        conn.sftp
            .remove_file(full_path.as_str())
            .await
            .map_err(error_message)
    }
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
        assert_eq!(
            normalize_sftp_path("\\\\wsl.localhost\\Ubuntu\\home\\elias\\"),
            "//wsl.localhost/Ubuntu/home/elias"
        );
        assert_eq!(
            normalize_sftp_path("///WSL.LOCALHOST/Ubuntu//home/"),
            "//wsl.localhost/Ubuntu/home"
        );
        assert_eq!(
            normalize_sftp_path("/wsl.localhost/Ubuntu"),
            "//wsl.localhost/Ubuntu"
        );
        assert_eq!(normalize_sftp_path("\\\\wsl.localhost\\"), "//wsl.localhost");
        assert_eq!(
            normalize_sftp_path("\\\\wsl$\\Debian\\home\\alice"),
            "//wsl$/Debian/home/alice"
        );
    }

    #[test]
    fn parses_wsl_list_output_in_utf16le_and_utf8() {
        let utf16_text = "docker-desktop\r\nUbuntu\r\nUbuntu\r\n\r\n";
        let utf16_bytes: Vec<u8> = utf16_text
            .encode_utf16()
            .flat_map(u16::to_le_bytes)
            .collect();
        assert_eq!(
            parse_wsl_list_output(&utf16_bytes),
            vec!["Ubuntu".to_string(), "docker-desktop".to_string()]
        );

        let mut with_bom = vec![0xFF, 0xFE];
        with_bom.extend_from_slice(&utf16_bytes);
        assert_eq!(
            parse_wsl_list_output(&with_bom),
            vec!["Ubuntu".to_string(), "docker-desktop".to_string()]
        );

        let utf8_bytes = b"Debian\nUbuntu-24.04\nWindows Subsystem for Linux has no installed distributions.\n";
        assert_eq!(
            parse_wsl_list_output(utf8_bytes),
            vec!["Debian".to_string(), "Ubuntu-24.04".to_string()]
        );
    }

    #[test]
    fn splits_wsl_unc_paths_and_encodes_base64() {
        assert_eq!(
            split_wsl_unc_path("//wsl.localhost/Ubuntu").unwrap(),
            Some(("Ubuntu", "/".to_string()))
        );
        assert_eq!(
            split_wsl_unc_path("//wsl.localhost/Ubuntu/home/elias/.nexus").unwrap(),
            Some(("Ubuntu", "/home/elias/.nexus".to_string()))
        );
        assert_eq!(
            split_wsl_unc_path("//wsl$/Debian/tmp").unwrap(),
            Some(("Debian", "/tmp".to_string()))
        );
        assert_eq!(split_wsl_unc_path("//wsl.localhost").unwrap(), None);
        assert_eq!(split_wsl_unc_path("/C:/Users/elias").unwrap(), None);
        assert!(split_wsl_unc_path("//wsl.localhost/bad distro/home").is_err());

        assert_eq!(sh_quote("/home/elias/it's here").unwrap(), "'/home/elias/it'\\''s here'");
        assert_eq!(encode_base64_lines(b""), "");
        assert_eq!(encode_base64_lines(b"{\"ok\":true}"), "eyJvayI6dHJ1ZX0=");
        assert_eq!(encode_base64_lines(b"f"), "Zg==");
        assert_eq!(encode_base64_lines(b"fo"), "Zm8=");
        assert_eq!(encode_base64_lines(b"foo"), "Zm9v");

        assert_eq!(
            join_sftp_entry("/home/elias", "cofres").unwrap(),
            "/home/elias/cofres"
        );
        assert_eq!(join_sftp_entry("/", "cofres").unwrap(), "/cofres");
        assert_eq!(
            join_sftp_entry("//wsl.localhost/Ubuntu/home/elias", ".nexus").unwrap(),
            "//wsl.localhost/Ubuntu/home/elias/.nexus"
        );
        assert!(validate_entry_name("../escape").is_err());
        assert!(validate_entry_name("sub/dir").is_err());
        assert!(validate_entry_name("bad:name").is_err());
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
