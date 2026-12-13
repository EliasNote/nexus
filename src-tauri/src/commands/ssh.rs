use ssh2::Session;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::State;

pub struct SshConnection {
    pub session: Session,
    pub file_path: String,
}

#[derive(Default)]
pub struct SshState(pub Mutex<Option<SshConnection>>);

#[tauri::command]
pub fn connect_ssh(
    state: State<'_, SshState>,
    host: String,
    username: String,
    caminho: String,
    password: Option<String>,
    private_key_path: Option<String>,
) -> Result<bool, String> {
    let tcp = TcpStream::connect(format!("{}:22", host)).map_err(|e| e.to_string())?;
    let mut sess = Session::new().map_err(|e| e.to_string())?;
    sess.set_tcp_stream(tcp);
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
    let file_path = caminho.trim().replace('\\', "/");
    let target = Path::new(&file_path);
    let sftp = sess.sftp().map_err(|e| e.to_string())?;

    // Verifica se o arquivo já existe ou se a pasta pai é válida para criá-lo depois
    let file_exists = match sftp.stat(target) {
        Ok(stat) => {
            if stat.is_dir() {
                return Err("O caminho informado é uma pasta. Informe o caminho completo até o arquivo.".into());
            }
            true
        }
        Err(_) => {
            let parent = target
                .parent()
                .ok_or("Caminho de arquivo inválido.")?;
            sftp.stat(parent)
                .map_err(|_| "A pasta de destino não existe no servidor.".to_string())?;
            false
        }
    };

    let mut guard = state
        .0
        .lock()
        .map_err(|_| "Falha ao acessar estado SSH.".to_string())?;

    *guard = Some(SshConnection {
        session: sess,
        file_path,
    });

    Ok(file_exists)
}

#[tauri::command]
pub fn ssh_read_file(state: State<'_, SshState>) -> Result<String, String> {
    let guard = state
        .0
        .lock()
        .map_err(|_| "Falha ao acessar estado SSH.".to_string())?;
    let conn = guard.as_ref().ok_or("Nenhuma sessão SSH ativa.")?;

    let sftp = conn.session.sftp().map_err(|e| e.to_string())?;
    let mut file = sftp
        .open(Path::new(&conn.file_path))
        .map_err(|e| format!("Erro ao abrir arquivo: {}", e))?;

    let mut conteudo = String::new();
    file.read_to_string(&mut conteudo)
        .map_err(|e| format!("Erro ao ler arquivo: {}", e))?;

    Ok(conteudo)
}

#[tauri::command]
pub fn ssh_write_file(state: State<'_, SshState>, content: String) -> Result<(), String> {
    let guard = state
        .0
        .lock()
        .map_err(|_| "Falha ao acessar estado SSH.".to_string())?;
    let conn = guard.as_ref().ok_or("Nenhuma sessão SSH ativa.")?;

    let sftp = conn.session.sftp().map_err(|e| e.to_string())?;
    let mut file = sftp
        .create(Path::new(&conn.file_path))
        .map_err(|e| format!("Erro ao criar/abrir arquivo para escrita: {}", e))?;

    file.write_all(content.as_bytes())
        .map_err(|e| format!("Erro ao gravar dados: {}", e))?;

    Ok(())
}

#[tauri::command]
pub fn disconnect_ssh(state: State<'_, SshState>) -> Result<(), String> {
    let mut guard = state
        .0
        .lock()
        .map_err(|_| "Falha ao acessar estado SSH.".to_string())?;
    *guard = None;
    Ok(())
}