use ssh2::Session;
use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::State;

pub struct SshConnection {
    pub session: Session,
    pub folder_path: String,
}

#[derive(Default)]
pub struct SshState(pub Mutex<Option<SshConnection>>);

// Timeouts
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const READ_WRITE_TIMEOUT: Duration = Duration::from_secs(15);

#[tauri::command]
pub async fn connect_ssh(
    state: State<'_, SshState>,
    host: String,
    username: String,
    caminho: String,
    password: Option<String>,
    private_key_path: Option<String>,
) -> Result<(), String> {
    // Resolve endereço
    let addr = format!("{}:22", host)
        .to_socket_addrs()
        .map_err(|e| e.to_string())?
        .next()
        .ok_or("Não foi possível resolver o endereço do host")?;

    // TCP connect com timeout
    let mut tcp = TcpStream::connect_timeout(&addr, CONNECT_TIMEOUT)
        .map_err(|e| format!("Timeout ou erro ao conectar: {}", e))?;

    // Timeouts de read/write no socket (afeta handshake e auth)
    tcp.set_read_timeout(Some(READ_WRITE_TIMEOUT))
        .map_err(|e| e.to_string())?;
    tcp.set_write_timeout(Some(READ_WRITE_TIMEOUT))
        .map_err(|e| e.to_string())?;

    let mut sess = Session::new().map_err(|e| e.to_string())?;
    sess.set_tcp_stream(tcp);
    
    // Handshake
    sess.handshake().map_err(|e| e.to_string())?;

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

    // Normaliza barras invertidas do Windows para evitar falhas no SFTP
    let folder_path = caminho.trim().replace('\\', "/");
    let target = Path::new(&folder_path);
    let sftp = sess.sftp().map_err(|e| e.to_string())?;

    // Verifica se o caminho informado é uma pasta válida
    match sftp.stat(target) {
        Ok(stat) => {
            if !stat.is_dir() {
                return Err("O caminho informado não é uma pasta. Informe o caminho de uma pasta.".into());
            }
        }
        Err(_) => {
            return Err("A pasta informada não existe no servidor.".into());
        }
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
    
    // Constrói o caminho completo: folder_path/filename
    let file_path = if conn.folder_path.ends_with('/') {
        format!("{}{}", conn.folder_path, filename)
    } else {
        format!("{}/{}", conn.folder_path, filename)
    };
    
    let target = Path::new(&file_path);
    
    match sftp.stat(target) {
        Ok(stat) => Ok(!stat.is_dir()), // true se for arquivo, false se for pasta
        Err(_) => Ok(false), // arquivo não existe
    }
}

#[tauri::command]
pub async fn ssh_read_file(state: State<'_, SshState>, filename: String) -> Result<String, String> {
    let guard = state
        .0
        .lock()
        .map_err(|_| "Falha ao acessar estado SSH.".to_string())?;
    let conn = guard.as_ref().ok_or("Nenhuma sessão SSH ativa.")?;

    let sftp = conn.session.sftp().map_err(|e| e.to_string())?;
    
    // Constrói o caminho completo: folder_path/filename
    let file_path = if conn.folder_path.ends_with('/') {
        format!("{}{}", conn.folder_path, filename)
    } else {
        format!("{}/{}", conn.folder_path, filename)
    };
    
    let mut file = sftp
        .open(Path::new(&file_path))
        .map_err(|e| format!("Erro ao abrir arquivo: {}", e))?;

    let mut conteudo = String::new();
    file.read_to_string(&mut conteudo)
        .map_err(|e| format!("Erro ao ler arquivo: {}", e))?;

    Ok(conteudo)
}

#[tauri::command]
pub async fn ssh_write_file(state: State<'_, SshState>, filename: String, content: String) -> Result<(), String> {
    let guard = state
        .0
        .lock()
        .map_err(|_| "Falha ao acessar estado SSH.".to_string())?;
    let conn = guard.as_ref().ok_or("Nenhuma sessão SSH ativa.")?;

    let sftp = conn.session.sftp().map_err(|e| e.to_string())?;
    
    // Constrói o caminho completo: folder_path/filename
    let file_path = if conn.folder_path.ends_with('/') {
        format!("{}{}", conn.folder_path, filename)
    } else {
        format!("{}/{}", conn.folder_path, filename)
    };
    
    let mut file = sftp
        .create(Path::new(&file_path))
        .map_err(|e| format!("Erro ao criar/abrir arquivo para escrita: {}", e))?;

    file.write_all(content.as_bytes())
        .map_err(|e| format!("Erro ao gravar dados: {}", e))?;

    Ok(())
}

#[tauri::command]
pub async fn ssh_delete_file(state: State<'_, SshState>, filename: String) -> Result<(), String> {
    let guard = state
        .0
        .lock()
        .map_err(|_| "Falha ao acessar estado SSH.".to_string())?;
    let conn = guard.as_ref().ok_or("Nenhuma sessão SSH ativa.")?;

    let sftp = conn.session.sftp().map_err(|e| e.to_string())?;

    // Constrói o caminho completo: folder_path/filename
    let file_path = if conn.folder_path.ends_with('/') {
        format!("{}{}", conn.folder_path, filename)
    } else {
        format!("{}/{}", conn.folder_path, filename)
    };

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