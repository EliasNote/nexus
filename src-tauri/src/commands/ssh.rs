use serde::Serialize;
use ssh2::{CheckResult, HashType, KnownHostFileKind, Session, Sftp};
use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::State;

#[derive(Serialize, Clone, Debug)]
pub struct SshEntry {
    pub name: String,
    pub is_dir: bool,
}

pub struct SshConnection {
    pub session: Session,
    pub folder_path: String,
}

#[derive(Default)]
pub struct SshState(pub Mutex<Option<SshConnection>>);

// Timeouts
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

    // Normaliza caminhos Windows no OpenSSH SFTP (ex: "C:" ou "C:/Users/..." -> "/C:" ou "/C:/Users/...")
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

fn resolve_target_folder(sftp: &Sftp, raw_path: &str) -> Result<String, String> {
    let trimmed = raw_path.trim();
    let folder_path = if trimmed.is_empty() || trimmed == "." {
        let resolved = sftp
            .realpath(Path::new("."))
            .map_err(|e| format!("Erro ao resolver pasta inicial do usuário: {}", e))?;
        normalize_sftp_path(&resolved.to_string_lossy())
    } else {
        normalize_sftp_path(trimmed)
    };

    let target = Path::new(&folder_path);
    match sftp.stat(target) {
        Ok(stat) => {
            if !stat.is_dir() {
                return Err(
                    "O caminho informado não é uma pasta. Informe o caminho de uma pasta.".into(),
                );
            }
        }
        Err(_) => {
            return Err("A pasta informada não existe no servidor.".into());
        }
    }

    Ok(folder_path)
}

fn join_sftp_file_path(folder_path: &str, filename: &str) -> String {
    if folder_path.ends_with('/') {
        format!("{}{}", folder_path, filename)
    } else {
        format!("{}/{}", folder_path, filename)
    }
}

#[tauri::command]
pub async fn connect_ssh(
    state: State<'_, SshState>,
    host: String,
    port: String,
    username: String,
    caminho: String,
    password: Option<String>,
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
    let addr_input = format!("{}:{}", host, port_number);

    // Resolve endereço
    let addr = addr_input
        .to_socket_addrs()
        .map_err(|e| format!("Não foi possível localizar {} na porta {}: {}", host, port_number, e))?
        .next()
        .ok_or_else(|| format!("Não foi possível localizar {} na porta {}.", host, port_number))?;

    // TCP connect com timeout
    let tcp = TcpStream::connect_timeout(&addr, CONNECT_TIMEOUT)
        .map_err(|e| format!("Não foi possível conectar a {} na porta {}: {}", host, port_number, e))?;

    // Timeouts de read/write no socket (afeta handshake e auth)
    tcp.set_read_timeout(Some(READ_WRITE_TIMEOUT))
        .map_err(|e| e.to_string())?;
    tcp.set_write_timeout(Some(READ_WRITE_TIMEOUT))
        .map_err(|e| e.to_string())?;

    let mut sess = Session::new().map_err(|e| e.to_string())?;
    sess.set_tcp_stream(tcp);

    // Handshake
    sess.handshake().map_err(|e| e.to_string())?;

    // Trust on first use: never authenticate before checking the server identity.
    let (server_key, key_type) = sess.host_key().ok_or("O servidor não apresentou uma chave SSH.")?;
    let fingerprint = sess.host_key_hash(HashType::Sha256)
        .ok_or("Não foi possível calcular a fingerprint da chave SSH.")?
        .iter().map(|byte| format!("{:02x}", byte)).collect::<String>();
    let known_hosts_path = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .map(PathBuf::from)
        .map(|home| home.join(".ssh").join("known_hosts"))
        .map_err(|_| "Não foi possível localizar a pasta pessoal para known_hosts.".to_string())?;
    let mut known_hosts = sess.known_hosts().map_err(|e| format!("Não foi possível abrir known_hosts: {}", e))?;
    if known_hosts_path.exists() {
        known_hosts.read_file(&known_hosts_path, KnownHostFileKind::OpenSSH)
            .map_err(|e| format!("Não foi possível ler known_hosts: {}", e))?;
    }
    match known_hosts.check_port(host, port_number, server_key) {
        CheckResult::Match => {}
        CheckResult::Mismatch => {
            if trusted_fingerprint.as_deref() != Some(fingerprint.as_str()) {
                return Err(format!("HOST_KEY_CHANGED:{}", fingerprint));
            }
            let known_name = if port_number == 22 { host.to_string() } else { format!("[{}]:{}", host, port_number) };
            let old_entries = known_hosts.hosts().map_err(|e| format!("Não foi possível ler entradas known_hosts: {}", e))?;
            for old_entry in old_entries {
                if old_entry.name() == Some(known_name.as_str()) {
                    known_hosts.remove(&old_entry).map_err(|e| format!("Não foi possível substituir a chave SSH: {}", e))?;
                }
            }
            known_hosts.add(&known_name, server_key, host, key_type.into())
                .map_err(|e| format!("Não foi possível registrar a nova chave SSH: {}", e))?;
            known_hosts.write_file(&known_hosts_path, KnownHostFileKind::OpenSSH)
                .map_err(|e| format!("Não foi possível salvar known_hosts: {}", e))?;
        }
        CheckResult::NotFound => {
            if trusted_fingerprint.as_deref() != Some(fingerprint.as_str()) {
                return Err(format!("HOST_KEY_UNKNOWN:{}", fingerprint));
            }
            if let Some(parent) = known_hosts_path.parent() {
                std::fs::create_dir_all(parent).map_err(|e| format!("Não foi possível criar .ssh: {}", e))?;
            }
            let known_host_name = if port_number == 22 { host.to_string() } else { format!("[{}]:{}", host, port_number) };
            known_hosts.add(&known_host_name, server_key, host, key_type.into())
                .map_err(|e| format!("Não foi possível registrar a chave SSH: {}", e))?;
            known_hosts.write_file(&known_hosts_path, KnownHostFileKind::OpenSSH)
                .map_err(|e| format!("Não foi possível salvar known_hosts: {}", e))?;
        }
        CheckResult::Failure => return Err("Não foi possível verificar a chave SSH do servidor.".into()),
    }

    if let Some(pass) = password.filter(|p| !p.is_empty()) {
        sess.userauth_password(&username, &pass)
            .map_err(|e| format!("Falha na senha: {}", e))?;
    } else if let Some(key_path) = private_key_path.filter(|k| !k.is_empty()) {
        sess.userauth_pubkey_file(&username, None, Path::new(&key_path), None)
            .map_err(|e| format!("Falha na chave SSH: {}", e))?;
    } else {
        let home = std::env::var("USERPROFILE")
            .or_else(|_| std::env::var("HOME"))
            .unwrap_or_default();

        let chave_ed25519 = PathBuf::from(&home).join(".ssh").join("id_ed25519");
        let chave_rsa = PathBuf::from(&home).join(".ssh").join("id_rsa");

        if chave_ed25519.exists() {
            sess.userauth_pubkey_file(&username, None, &chave_ed25519, None)
                .map_err(|e| format!("Falha com id_ed25519: {}", e))?;
        } else if chave_rsa.exists() {
            sess.userauth_pubkey_file(&username, None, &chave_rsa, None)
                .map_err(|e| format!("Falha com id_rsa: {}", e))?;
        } else {
            return Err("Informe uma senha ou o caminho para uma chave SSH.".into());
        }
    }

    if !sess.authenticated() {
        return Err("Não foi possível autenticar no servidor.".into());
    }

    let folder_path = {
        let sftp = sess.sftp().map_err(|e| e.to_string())?;
        resolve_target_folder(&sftp, &caminho)?
    };

    let mut guard = state
        .0
        .lock()
        .map_err(|_| "Falha ao acessar estado SSH.".to_string())?;

    *guard = Some(SshConnection {
        session: sess,
        folder_path,
    });

    Ok(())
}

#[tauri::command]
pub async fn ssh_file_exists(
    state: State<'_, SshState>,
    filename: String,
) -> Result<bool, String> {
    let guard = state
        .0
        .lock()
        .map_err(|_| "Falha ao acessar estado SSH.".to_string())?;
    let conn = guard.as_ref().ok_or("Nenhuma sessão SSH ativa.")?;

    let sftp = conn.session.sftp().map_err(|e| e.to_string())?;
    let file_path = join_sftp_file_path(&conn.folder_path, &filename);
    let target = Path::new(&file_path);

    match sftp.stat(target) {
        Ok(stat) => Ok(!stat.is_dir()),
        Err(_) => Ok(false),
    }
}

#[tauri::command]
pub async fn ssh_read_file(
    state: State<'_, SshState>,
    filename: String,
) -> Result<String, String> {
    let guard = state
        .0
        .lock()
        .map_err(|_| "Falha ao acessar estado SSH.".to_string())?;
    let conn = guard.as_ref().ok_or("Nenhuma sessão SSH ativa.")?;

    let sftp = conn.session.sftp().map_err(|e| e.to_string())?;
    let file_path = join_sftp_file_path(&conn.folder_path, &filename);

    let mut file = sftp
        .open(Path::new(&file_path))
        .map_err(|e| format!("Erro ao abrir arquivo: {}", e))?;

    let mut conteudo = String::new();
    file.read_to_string(&mut conteudo)
        .map_err(|e| format!("Erro ao ler arquivo: {}", e))?;

    Ok(conteudo)
}

#[tauri::command]
pub async fn ssh_write_file(
    state: State<'_, SshState>,
    filename: String,
    content: String,
) -> Result<(), String> {
    let guard = state
        .0
        .lock()
        .map_err(|_| "Falha ao acessar estado SSH.".to_string())?;
    let conn = guard.as_ref().ok_or("Nenhuma sessão SSH ativa.")?;

    let sftp = conn.session.sftp().map_err(|e| e.to_string())?;
    let file_path = join_sftp_file_path(&conn.folder_path, &filename);

    let mut file = sftp
        .create(Path::new(&file_path))
        .map_err(|e| format!("Erro ao criar/abrir arquivo para escrita: {}", e))?;

    file.write_all(content.as_bytes())
        .map_err(|e| format!("Erro ao gravar dados: {}", e))?;

    Ok(())
}

#[tauri::command]
pub async fn ssh_delete_file(
    state: State<'_, SshState>,
    filename: String,
) -> Result<(), String> {
    let guard = state
        .0
        .lock()
        .map_err(|_| "Falha ao acessar estado SSH.".to_string())?;
    let conn = guard.as_ref().ok_or("Nenhuma sessão SSH ativa.")?;

    let sftp = conn.session.sftp().map_err(|e| e.to_string())?;
    let file_path = join_sftp_file_path(&conn.folder_path, &filename);

    sftp.unlink(Path::new(&file_path))
        .map_err(|e| format!("Erro ao deletar arquivo: {}", e))?;

    Ok(())
}

#[tauri::command]
pub async fn disconnect_ssh(state: State<'_, SshState>) -> Result<(), String> {
    let mut guard = state
        .0
        .lock()
        .map_err(|_| "Falha ao acessar estado SSH.".to_string())?;
    *guard = None;
    Ok(())
}

#[tauri::command]
pub async fn ssh_list_dir(
    state: State<'_, SshState>,
    path: Option<String>,
) -> Result<Vec<SshEntry>, String> {
    let guard = state
        .0
        .lock()
        .map_err(|_| "Falha ao acessar estado SSH.".to_string())?;
    let conn = guard.as_ref().ok_or("Nenhuma sessão SSH ativa.")?;

    let sftp = conn.session.sftp().map_err(|e| e.to_string())?;

    let target_path = match path {
        Some(p) if !p.trim().is_empty() => normalize_sftp_path(&p),
        _ => conn.folder_path.clone(),
    };

    let target = Path::new(&target_path);

    match sftp.stat(target) {
        Ok(stat) => {
            if !stat.is_dir() {
                return Err("O caminho informado não é uma pasta.".into());
            }
        }
        Err(_) => {
            return Err("A pasta informada não existe no servidor.".into());
        }
    }

    let entries = sftp
        .readdir(target)
        .map_err(|e| format!("Erro ao listar diretório: {}", e))?;

    let mut result = Vec::new();
    for (entry, stat) in entries {
        let Some(os_name) = entry.file_name() else {
            continue;
        };
        let name = os_name.to_string_lossy().to_string();

        if name == "." || name == ".." || name.is_empty() {
            continue;
        }

        let is_dir = if stat.file_type().is_symlink() {
            let full = entry.to_string_lossy().replace('\\', "/");
            sftp.stat(Path::new(&full))
                .map(|s| s.is_dir())
                .unwrap_or(false)
        } else {
            stat.is_dir()
        };

        result.push(SshEntry { name, is_dir });
    }

    result.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });

    Ok(result)
}

#[tauri::command]
pub async fn ssh_set_path(
    state: State<'_, SshState>,
    path: String,
) -> Result<(), String> {
    let mut guard = state
        .0
        .lock()
        .map_err(|_| "Falha ao acessar estado SSH.".to_string())?;
    let conn = guard.as_mut().ok_or("Nenhuma sessão SSH ativa.")?;

    let folder_path = {
        let sftp = conn.session.sftp().map_err(|e| e.to_string())?;
        resolve_target_folder(&sftp, &path)?
    };

    conn.folder_path = folder_path;
    Ok(())
}

#[tauri::command]
pub async fn ssh_home_dir(state: State<'_, SshState>) -> Result<String, String> {
    let guard = state
        .0
        .lock()
        .map_err(|_| "Falha ao acessar estado SSH.".to_string())?;
    let conn = guard.as_ref().ok_or("Nenhuma sessão SSH ativa.")?;

    let sftp = conn.session.sftp().map_err(|e| e.to_string())?;
    let home = sftp
        .realpath(Path::new("."))
        .map_err(|e| format!("Erro ao obter pasta do usuário: {}", e))?;

    Ok(normalize_sftp_path(&home.to_string_lossy()))
}
