# Tutorial: Configuração manual da VM — teatro-backend

Este tutorial mostra como configurar manualmente, passo a passo, uma VM **Ubuntu 24.04 LTS** para rodar a API **teatro-backend** (Node.js + Express) com banco **MySQL**. A API é gerenciada pelo **PM2** e servida através de um proxy reverso, que pode ser o **NGINX** ou o **Apache2** (você escolhe um dos dois).

**Cada máquina roda um único ambiente.** O mesmo passo a passo serve tanto para configurar a VM de **Prod** (API pública, usada pelo site em produção) quanto a de **Dev** (para testar mudanças antes de levá-las à produção). O que muda entre elas são poucos valores, listados na tabela "Informações usadas neste tutorial". O ambiente é definido por uma única linha no `.env` da máquina: `NODE_ENV=prod` ou `NODE_ENV=dev`.

O processo está dividido em etapas:

- **Parte 1**: configuração completa da aplicação e teste via IP da VM, **antes** de o DNS apontar para o domínio.
- **Parte 2**: emissão do certificado SSL, **depois** que o DNS já estiver propagado.
- **Parte 3**: referência dos scripts do `package.json`.
- **Parte 4**: operação do dia a dia (deploy de atualizações, logs e solução de problemas).

> 💡 A divisão entre Parte 1 e Parte 2 existe porque o Certbot (ferramenta que gera o certificado SSL) precisa validar o domínio via HTTP, e isso só funciona se o DNS já estiver apontando para o IP da VM. Assim você confirma que a API funciona antes de mexer com DNS e certificado.

---

## Como a aplicação funciona (o que importa para o deploy)

Antes de começar, vale entender alguns detalhes do código que guiam as escolhas deste tutorial:

| Aspecto | Como funciona no projeto | Onde está |
|---|---|---|
| Ponto de entrada | `node server.js` | `server.js` |
| Rotas | Todas sob o prefixo `/v1` (ex.: `GET /v1/` retorna o status da API e do banco) | `server.js`, `routes.js`, `api/status.api.js` |
| Arquivo `.env` | Carregado do diretório do `server.js` **antes** de qualquer configuração ser lida | `server.js` |
| Ambiente | Variável `NODE_ENV` (no `.env` ou no ambiente do processo). Valores reconhecidos: `prod`, `dev`, `local` (padrão) e `test`. Alternativa: 1º argumento após `server.js` | `app_config.js` |
| Porta | Variável `PORT`. Padrão: **8089**. Alternativa: 2º argumento após `server.js` | `app_config.js` |
| Commit exibido no status | Variável `GIT_COMMIT`. Padrão: `local`. Alternativa: 3º argumento após `server.js` | `app_config.js` |
| Banco | MySQL via `knex` + `mysql2`, configurado pelas variáveis `TYPEORM_*` | `core/database.js` |
| Uploads | Arquivos (jpg/png, até **10 MB**) são gravados em `./temp_uploads/` e enviados a um bucket S3-compatível (Cloudflare R2) | `upload.js` |
| E-mails | Enviados via Mailjet **somente** quando o ambiente é `prod`. Nos demais, o conteúdo do e-mail só é impresso no log | `email.js` |
| Proxy | `trust proxy` está ativo: a API lê o IP real do cliente do cabeçalho `X-Forwarded-For` enviado pelo proxy | `server.js`, `routes.js` |

> ℹ️ Uma variável já definida no ambiente do processo tem prioridade sobre o `.env`, porque o `dotenv` não sobrescreve valores existentes. Por isso, no servidor, **não** defina `NODE_ENV` no shell nem no comando do PM2: deixe que o `.env` decida.

Diferenças práticas entre os ambientes:

| | `prod` | `dev` |
|---|---|---|
| E-mails (cadastro, confirmação, contato) | Enviados de verdade via Mailjet | Apenas impressos no log (`pm2 logs`) |
| URL base usada em links gerados pela API (`getWebsiteURL`) | `PROD_URL` | `DEV_URL` |

---

## Informações usadas neste tutorial

Valores **iguais** nas duas máquinas:

| Item | Valor |
|---|---|
| Repositório | `https://github.com/biancakaiser/teatro-backend.git` |
| Diretório da aplicação | `/var/www/teatro-backend` |
| Porta interna da API | `8089` |
| Nome do processo no PM2 | `teatro-backend` |
| Banco de dados | `teatro_node` |
| Usuário do banco | `teatro_node_user` |
| E-mail para o SSL | `contato@teatromusicadosp.com.br` |
| Usuário do sistema que roda a API | o usuário com que você acessa a VM por SSH (na AWS, normalmente `ubuntu`) |

Valores que **mudam** conforme a máquina:

| Item | VM de Prod | VM de Dev |
|---|---|---|
| `NODE_ENV` (no `.env`) | `prod` | `dev` |
| Domínio | `api.teatromusicadosp.com.br` | `dev.teatromusicadosp.com.br` |
| Branch | `main` | `main` ou a branch que você quer testar |
| Instalação das dependências | `npm ci --omit=dev` | `npm ci` |
| Bucket de arquivos (sugestão) | `teatro-static` | `teatro-static-dev` |
| E-mails | Enviados de verdade | Só aparecem no log |

Nos comandos e arquivos deste tutorial aparece o domínio de **Prod** (`api.teatromusicadosp.com.br`). **Na VM de Dev, troque-o por `dev.teatromusicadosp.com.br`.** Os demais pontos em que Dev é diferente estão indicados no próprio passo.

> 🔒 **A API não roda como root.** O Node e o PM2 rodam com o seu usuário comum. O `sudo` só aparece em comandos de sistema (apt, systemctl, MySQL, NGINX/Apache). Assim, uma eventual falha de segurança na API não dá acesso de root à VM.

---

# Parte 1: configuração e teste local (sem DNS)

Nesta etapa você vai deixar a aplicação rodando e acessível pelo **IP da VM**, ainda sem HTTPS.

## 1.1 Atualizar o sistema e ajustar o fuso horário

```bash
sudo apt-get update -y
sudo apt-get upgrade -y
sudo timedatectl set-timezone America/Sao_Paulo
```

A API grava datas (sessões, cadastros etc.) usando o fuso do sistema, então a VM deve estar no fuso de São Paulo, o mesmo usado no `Dockerfile` do projeto.

## 1.2 Instalar dependências básicas

```bash
sudo apt-get install -y curl git build-essential python3 ufw
```

- `curl` e `git`: necessários para baixar instaladores e clonar o repositório.
- `build-essential` e `python3`: compiladores usados pelo `npm` caso precise compilar módulos nativos (o projeto usa `bcrypt`, que pode precisar ser compilado na instalação).
- `ufw`: firewall que vamos configurar mais adiante.

## 1.3 Instalar o Node.js

Use o repositório oficial da NodeSource para instalar o Node.js **24.x (LTS)**. O Node 20 já chegou ao fim do suporte, e as dependências atuais do projeto (`@aws-sdk/client-s3`, `mysql2`, `dotenv` 17) exigem uma versão recente.

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo bash -
sudo apt-get install -y nodejs
```

Confirme a instalação:

```bash
node -v   # deve mostrar v24.x
npm -v
```

## 1.4 Instalar o PM2

O PM2 é o gerenciador de processos que mantém a API rodando em segundo plano e a reinicia automaticamente em caso de falha ou de reboot da VM.

```bash
sudo npm install -g pm2
pm2 -v
```

> ℹ️ O `package.json` do projeto também traz uma cópia antiga do PM2 (v3) como dependência, usada pelos scripts `prod`, `launchpad` e `pm2`. Neste tutorial usamos **somente o PM2 global**. Misturar os dois faz o PM2 avisar que o processo em memória está desatualizado. Veja a Parte 3.

## 1.5 Instalar e configurar o MySQL

```bash
sudo apt-get install -y mysql-server
sudo systemctl enable --now mysql
```

Acesse o console do MySQL como root:

```bash
sudo mysql
```

Dentro do console, crie o banco e o usuário da aplicação. Troque `SUA_SENHA_AQUI` por uma senha forte (de preferência diferente em Prod e em Dev); ela vai para o `.env` no passo 1.7.

```sql
CREATE DATABASE IF NOT EXISTS teatro_node CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'teatro_node_user'@'127.0.0.1' IDENTIFIED BY 'SUA_SENHA_AQUI';
GRANT ALL PRIVILEGES ON teatro_node.* TO 'teatro_node_user'@'127.0.0.1';
FLUSH PRIVILEGES;
EXIT;
```

> 🔒 O usuário só acessa o banco a partir de `127.0.0.1` (de dentro da própria VM). Assim o banco não fica exposto na rede externa.

> ⚠️ Use `127.0.0.1`, e não `localhost`, no `.env` (`TYPEORM_HOST`). O usuário foi criado para `127.0.0.1`; com `localhost` a conexão pode sair por outro caminho (socket ou IPv6) e ser recusada com *Access denied*.

## 1.6 Clonar o repositório

Crie o diretório já pertencendo ao seu usuário (`$USER`) e clone o projeto:

```bash
sudo install -d -o "$USER" -g "$USER" /var/www/teatro-backend
git clone --branch main https://github.com/biancakaiser/teatro-backend.git /var/www/teatro-backend
```

Na VM de Dev, troque `main` pela branch que você quer testar, se for o caso.

A pasta `temp_uploads/`, onde a API grava os uploads temporários, já vem no repositório e fica com o seu usuário como dono, então a API consegue escrever nela.

## 1.7 Criar o arquivo `.env`

O projeto traz um modelo em `env_example.txt`. Crie o `.env` da máquina:

```bash
nano /var/www/teatro-backend/.env
```

```env
# Environment settings
# Prod: NODE_ENV=prod | Dev: NODE_ENV=dev
NODE_ENV=prod
PORT=8089

# Database connection settings
TYPEORM_USERNAME=teatro_node_user
TYPEORM_PASSWORD=SUA_SENHA_AQUI
TYPEORM_HOST="127.0.0.1"
TYPEORM_PORT=3306
TYPEORM_DATABASE=teatro_node

# Server URL settings
PROD_URL="https://api.teatromusicadosp.com.br"
DEV_URL="https://dev.teatromusicadosp.com.br"
LOCAL_URL="http://localhost:8089"

# Storage connection settings (Cloudflare R2, API compatível com S3)
# Em Dev, use de preferência um bucket e credenciais separados
STORAGE_REGION=auto
STORAGE_USER_ID=SEU_ACCOUNT_ID_DO_CLOUDFLARE
STORAGE_ACCESS_KEY_ID=SUA_ACCESS_KEY
STORAGE_SECRET_ACCESS_KEY=SUA_SECRET_KEY
STORAGE_BUCKET_NAME="teatro-static"
STORAGE_CUSTOM_URL="https://static.teatromusicadosp.com.br"
```

Proteja o arquivo para que só o seu usuário consiga lê-lo:

```bash
chmod 600 /var/www/teatro-backend/.env
```

### O que cada variável faz

| Variável | Usada em | Para que serve |
|---|---|---|
| `NODE_ENV` | `app_config.js` | **Define o ambiente da máquina**: `prod` ou `dev` (também existem `local` e `test`, para uso fora do servidor). |
| `PORT` | `app_config.js` | Porta interna em que a API escuta. Padrão: 8089. Se mudar, ajuste também o proxy (passo 1.12). |
| `TYPEORM_HOST`, `TYPEORM_PORT`, `TYPEORM_USERNAME`, `TYPEORM_PASSWORD`, `TYPEORM_DATABASE` | `app_config.js` | Conexão com o MySQL. Apesar do prefixo "TYPEORM", o projeto usa knex, não TypeORM. |
| `PROD_URL`, `DEV_URL`, `LOCAL_URL` | `app_config.js` | URL pública da API em cada ambiente. Entra nos links gerados pela API (link de confirmação de e-mail, URL de arquivos locais). O `NODE_ENV` define qual delas é usada. |
| `SWAGGER_ENABLED` | `app_config.js` | Opcional. Com `true`, liga a documentação da API (`/v1/docs`) em Prod. Nos ambientes `dev`, `local` e `test` ela já fica ligada. |
| `STORAGE_USER_ID` | `upload.js` | Account ID do Cloudflare. Monta o endpoint `https://<ID>.r2.cloudflarestorage.com`. |
| `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY` | `upload.js` | Credenciais do bucket. **Sem elas, os uploads falham.** |
| `STORAGE_BUCKET_NAME` | `upload.js` | Nome do bucket (padrão: `teatromusicadosp`). |
| `STORAGE_REGION` | `upload.js` | Região. Para o R2 use `auto` (é o padrão). |
| `STORAGE_CUSTOM_URL` | `upload.js` | Domínio público do bucket, usado para montar a URL das imagens. |
| `STORAGE_ENDPOINT` | `upload.js` | Opcional. Só preencha, com a URL completa, se o endpoint não seguir o padrão do R2. O `dotenv` não expande `${...}`. |

A variável `GIT_COMMIT` **não** vai no `.env`: ela é passada no comando do PM2 (passo 1.10), para refletir o commit em execução.

> ℹ️ As variáveis `APP_NAME`, `LOG_LEVEL`, `TIMEZONE` e `TYPEORM_SOCKET`, presentes no `env_example.txt`, **não são lidas pelo código atual** e por isso foram omitidas. A antiga `ENVIRONMENT` foi substituída por `NODE_ENV`.

## 1.8 Instalar as dependências

O projeto não tem etapa de build: o código roda direto com o Node.

```bash
cd /var/www/teatro-backend

# VM de Prod: só as dependências de produção
npm ci --omit=dev

# VM de Dev: todas as dependências, incluindo as ferramentas de desenvolvimento
npm ci
```

Por que a diferença: em Prod basta o necessário para rodar a API. Em Dev, as dependências de desenvolvimento (`nodemon`, `mocha`, `eslint`, `cross-env`) permitem rodar `npm run eslint`, `npm run test:docs` e os demais scripts da Parte 3 direto no servidor.

> ⚠️ Com `--omit=dev`, os scripts `npm start` e `npm run prod` **não funcionam**, porque dependem do `cross-env` e do `nodemon`, que são dependências de desenvolvimento. Isso não é um problema: neste tutorial o PM2 executa o `server.js` diretamente (passo 1.10).

## 1.9 Criar a estrutura do banco (tabelas)

A API **não cria as tabelas ao iniciar**: a sincronização automática está desligada (`sync: false` em `app_config.js`). Escolha uma das opções abaixo.

**Opção A: importar um dump (recomendada se já existe um ambiente em uso)**

No servidor de origem:

```bash
mysqldump --single-transaction --routines --no-tablespaces -u USUARIO -p NOME_DO_BANCO > teatro_dump.sql
```

Copie o arquivo para a VM (por exemplo, com `scp`) e importe:

```bash
mysql -h 127.0.0.1 -u teatro_node_user -p teatro_node < teatro_dump.sql
```

> 🔒 Um dump de produção contém dados pessoais (tabela `User`: e-mails, nomes e hashes de senha). Se for usá-lo na VM de Dev, considere anonimizar esses dados antes.

**Opção B: gerar o schema a partir do modelo do MySQL Workbench**

O repositório tem o modelo do banco em `database/model.mwb`. Abra-o no MySQL Workbench, use **Database → Forward Engineer** para gerar o SQL e importe o arquivo gerado com o mesmo comando `mysql ... < arquivo.sql` da opção A.

**Opção C: usar a sincronização do próprio código (banco vazio)**

O projeto tem uma rotina (`core/database.js` → `sync()`) que cria e altera tabelas a partir dos arquivos em `models/`. Para executá-la uma única vez:

```bash
cd /var/www/teatro-backend
node -e "require('dotenv').config({ path: '.env' }); require('./core/database').sync().then(() => { console.log('sync ok'); process.exit(0); }).catch((e) => { console.error(e); process.exit(1); })"
```

> ⚠️ A opção C não foi validada para este tutorial. A rotina cria as tabelas em paralelo, e as chaves estrangeiras podem falhar se a tabela referenciada ainda não existir. Prefira as opções A ou B e, se usar a C, teste-a primeiro na VM de Dev.

**Primeiro usuário administrador (banco novo)**

Com a API já rodando (passo 1.10), cadastre-se pela rota `POST /v1/user/signup` (pelo frontend ou por um cliente HTTP) e depois promova o usuário direto no banco:

```bash
sudo mysql teatro_node -e "UPDATE \`User\` SET role = 'ADMIN', status = 'APPROVED' WHERE email = 'seu-email@exemplo.com';"
```

## 1.10 Subir a aplicação com o PM2

Inicie a API com o PM2 global, a partir do diretório do projeto:

```bash
cd /var/www/teatro-backend
GIT_COMMIT=$(git rev-parse --short HEAD) pm2 start server.js --name teatro-backend \
  --log-date-format "YYYY-MM-DD HH:mm:ss.SSS" --max-memory-restart 512M
pm2 save
```

O que esse comando faz:

- Executa o `server.js` diretamente, sem `npm start`. O `npm start` usaria o `nodemon` com `NODE_ENV=dev` forçado, mesmo em produção.
- O **ambiente** (`prod` ou `dev`) e a **porta** vêm do `.env` da máquina. Por isso o comando é **idêntico** nas VMs de Prod e de Dev.
- `GIT_COMMIT` registra o hash do commit em execução, que aparece no campo `commit` de `GET /v1/`.
- `--log-date-format` adiciona data e hora a cada linha de log.
- `--max-memory-restart` reinicia a API se ela passar de 512 MB de memória.
- O `cd` é necessário: a API usa caminhos relativos ao diretório atual (`./temp_uploads`, `models/`), e o PM2 guarda esse diretório para os próximos reinícios.

Configure o PM2 para iniciar automaticamente no boot da VM, **com o seu usuário**:

```bash
sudo env PATH="$PATH:/usr/bin" pm2 startup systemd -u "$USER" --hp "$HOME"
pm2 save
```

Opcional, mas recomendado: ative a rotação de logs para que eles não ocupem o disco todo.

```bash
pm2 install pm2-logrotate
```

Verifique se está tudo rodando:

```bash
pm2 status
pm2 logs teatro-backend --lines 50
```

No log deve aparecer algo como `Teatro Backend API v1 (prod) running on localhost:8089/v1` (ou `(dev)`, na VM de Dev).

> ℹ️ Os comandos `pm2` são executados **sem `sudo`**. Se você rodar `sudo pm2 status`, verá a lista de processos do root, que estará vazia.

## 1.11 Testar a API direto na VM (sem proxy)

```bash
curl http://127.0.0.1:8089/v1/
```

A resposta esperada é parecida com:

```json
{"serverName":"backend-teatro","apiVersion":"1.0.1","environment":"prod","commit":"460dfa1","db_online":true}
```

- `environment` deve ser igual ao `NODE_ENV` do `.env` da máquina (`prod` ou `dev`).
- `db_online` deve ser `true`. Se for `false`, revise o `.env` e o passo 1.5 (veja também a Parte 4).

> ⚠️ Acessar `/` (sem o `/v1`) retorna `Cannot GET /`. Isso é esperado: todas as rotas ficam sob `/v1`.

## 1.12 Configurar o proxy reverso: NGINX **ou** Apache2

O proxy recebe as requisições nas portas 80/443 e as repassa para a API na porta interna 8089.

**Escolha apenas um**, A (NGINX) ou B (Apache2), e siga somente a seção correspondente, aqui e na Parte 2. Os dois disputam a porta 80, então não instale ambos.

Pontos específicos deste projeto que as duas configurações levam em conta:

- **Tamanho do upload:** a API aceita imagens de até 10 MB. O NGINX, por padrão, recusa corpos maiores que 1 MB (*413 Request Entity Too Large*), por isso o limite é aumentado para 12 MB.
- **Cabeçalhos de proxy:** a API usa `X-Forwarded-For` para registrar o IP real do cliente, então o proxy precisa enviá-lo.

> Na VM de Dev, troque `api.teatromusicadosp.com.br` por `dev.teatromusicadosp.com.br` nos arquivos abaixo.

### 1.12-A Opção NGINX

```bash
sudo apt-get install -y nginx
```

Crie o arquivo de configuração do site:

```bash
sudo nano /etc/nginx/sites-available/teatro-backend
```

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name api.teatromusicadosp.com.br;

    # Uploads de imagens (a API aceita até 10 MB por arquivo)
    client_max_body_size 12M;

    access_log /var/log/nginx/teatro-backend.access.log;
    error_log  /var/log/nginx/teatro-backend.error.log;

    location / {
        proxy_pass http://127.0.0.1:8089;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Ative o site, desative o site padrão do NGINX, teste e recarregue:

```bash
sudo ln -sf /etc/nginx/sites-available/teatro-backend /etc/nginx/sites-enabled/teatro-backend
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx
```

O `nginx -t` valida a configuração antes de recarregar. Se der erro, revise o arquivo antes de continuar.

### 1.12-B Opção Apache2

```bash
sudo apt-get install -y apache2
sudo a2enmod proxy proxy_http headers
```

- `proxy` e `proxy_http`: permitem que o Apache repasse as requisições para a API.
- `headers`: permite enviar o cabeçalho `X-Forwarded-Proto` para a API.

> ℹ️ O Apache envia `X-Forwarded-For` automaticamente quando atua como proxy (`mod_proxy`), então não é preciso configurar esse cabeçalho.

Crie o arquivo de configuração do site (no Apache, o nome **precisa** terminar em `.conf`):

```bash
sudo nano /etc/apache2/sites-available/teatro-backend.conf
```

```apache
<VirtualHost *:80>
    ServerName api.teatromusicadosp.com.br

    ProxyRequests Off
    ProxyPreserveHost On
    ProxyPass        / http://127.0.0.1:8089/
    ProxyPassReverse / http://127.0.0.1:8089/

    # Informa à API se a requisição original veio por http ou https
    RequestHeader set X-Forwarded-Proto expr=%{REQUEST_SCHEME}

    # Uploads de imagens (a API aceita até 10 MB por arquivo): 12 MB
    LimitRequestBody 12582912

    ErrorLog  ${APACHE_LOG_DIR}/teatro-backend.error.log
    CustomLog ${APACHE_LOG_DIR}/teatro-backend.access.log combined
</VirtualHost>
```

Ative o site, desative o site padrão do Apache, teste e recarregue:

```bash
sudo a2ensite teatro-backend
sudo a2dissite 000-default
sudo apache2ctl configtest
sudo systemctl reload apache2
```

O `apache2ctl configtest` deve responder `Syntax OK`. Se der erro, revise o arquivo antes de continuar.

## 1.13 Configurar o firewall

Libere o SSH e o perfil do servidor web que você escolheu:

```bash
sudo ufw allow OpenSSH

# Se escolheu NGINX:
sudo ufw allow 'Nginx Full'
# Se escolheu Apache2:
sudo ufw allow 'Apache Full'

sudo ufw --force enable
sudo ufw status
```

Os perfis `Nginx Full` e `Apache Full` liberam as portas 80 e 443. A porta interna da API (8089) **não** deve ser liberada: a API escuta em todas as interfaces, e é o firewall que impede o acesso direto a ela de fora da VM.

> ☁️ Se a VM estiver na nuvem (AWS, GCP etc.), libere também as portas **22, 80 e 443** no *Security Group* (ou nas regras de firewall do provedor). O UFW não controla esse bloqueio externo.

## 1.14 Testar via IP da VM

Como o DNS ainda não aponta para a VM, informe o domínio no cabeçalho `Host`, que é o que o NGINX ou o Apache usa para escolher o site:

```bash
curl -H "Host: api.teatromusicadosp.com.br" http://SEU_IP_DA_VM/v1/
```

(Na VM de Dev: `-H "Host: dev.teatromusicadosp.com.br"`.)

Para testar pelo navegador antes do DNS, adicione temporariamente ao arquivo `hosts` **do seu computador** (`/etc/hosts` no Linux/macOS, `C:\Windows\System32\drivers\etc\hosts` no Windows):

```
SEU_IP_DA_VM  api.teatromusicadosp.com.br
```

Remova essa linha depois que o DNS estiver configurado.

Se a chamada retornar o JSON de status com `db_online: true` e o `environment` correto, a Parte 1 está concluída: o backend está rodando, conectado ao banco e acessível pelo proxy. ✅

---

# Parte 2: DNS apontado e emissão do certificado SSL

Siga esta etapa **somente depois** que o registro DNS do tipo `A` do domínio da máquina (`api.teatromusicadosp.com.br` ou `dev.teatromusicadosp.com.br`) estiver apontando para o IP da VM.

## 2.1 Confirmar que o DNS já propagou

```bash
dig +short api.teatromusicadosp.com.br
```

ou:

```bash
nslookup api.teatromusicadosp.com.br
```

O resultado deve mostrar o IP público da VM. Se ainda não bater, aguarde a propagação (de minutos a algumas horas) antes de continuar. Se você editou o arquivo `hosts` do seu computador no passo 1.14, remova a linha agora para testar o DNS de verdade.

## 2.2 Instalar o Certbot

```bash
# Se escolheu NGINX:
sudo apt-get install -y certbot python3-certbot-nginx

# Se escolheu Apache2:
sudo apt-get install -y certbot python3-certbot-apache
```

## 2.3 Emitir o certificado SSL

```bash
# Se escolheu NGINX:
sudo certbot --nginx -d api.teatromusicadosp.com.br --agree-tos -m contato@teatromusicadosp.com.br --redirect

# Se escolheu Apache2:
sudo certbot --apache -d api.teatromusicadosp.com.br --agree-tos -m contato@teatromusicadosp.com.br --redirect
```

O que esse comando faz:

- Confirma que você controla o domínio, via HTTP (por isso o DNS precisa estar apontado).
- Gera o certificado SSL pelo Let's Encrypt.
- Ajusta automaticamente a configuração do servidor web para escutar na porta 443 com o certificado.
- Com `--redirect`, cria uma regra que redireciona todo o tráfego HTTP para HTTPS.

## 2.4 Conferir a configuração final

### NGINX

O arquivo `/etc/nginx/sites-available/teatro-backend` deve ficar parecido com isto (o Certbot adiciona os trechos marcados):

```nginx
server {
    server_name api.teatromusicadosp.com.br;

    client_max_body_size 12M;

    access_log /var/log/nginx/teatro-backend.access.log;
    error_log  /var/log/nginx/teatro-backend.error.log;

    location / {
        proxy_pass http://127.0.0.1:8089;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    listen [::]:443 ssl ipv6only=on; # managed by Certbot
    listen 443 ssl; # managed by Certbot
    ssl_certificate /etc/letsencrypt/live/api.teatromusicadosp.com.br/fullchain.pem; # managed by Certbot
    ssl_certificate_key /etc/letsencrypt/live/api.teatromusicadosp.com.br/privkey.pem; # managed by Certbot
    include /etc/letsencrypt/options-ssl-nginx.conf; # managed by Certbot
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem; # managed by Certbot
}

server {
    if ($host = api.teatromusicadosp.com.br) {
        return 301 https://$host$request_uri;
    } # managed by Certbot

    listen 80;
    listen [::]:80;
    server_name api.teatromusicadosp.com.br;
    return 404; # managed by Certbot
}
```

### Apache2

O Certbot **não altera** o bloco HTTPS dentro do seu arquivo: ele cria um novo arquivo, `/etc/apache2/sites-available/teatro-backend-le-ssl.conf`, com uma cópia do VirtualHost na porta 443, e o ativa:

```apache
<IfModule mod_ssl.c>
<VirtualHost *:443>
    ServerName api.teatromusicadosp.com.br

    ProxyRequests Off
    ProxyPreserveHost On
    ProxyPass        / http://127.0.0.1:8089/
    ProxyPassReverse / http://127.0.0.1:8089/

    RequestHeader set X-Forwarded-Proto expr=%{REQUEST_SCHEME}
    LimitRequestBody 12582912

    ErrorLog  ${APACHE_LOG_DIR}/teatro-backend.error.log
    CustomLog ${APACHE_LOG_DIR}/teatro-backend.access.log combined

    SSLCertificateFile /etc/letsencrypt/live/api.teatromusicadosp.com.br/fullchain.pem
    SSLCertificateKeyFile /etc/letsencrypt/live/api.teatromusicadosp.com.br/privkey.pem
    Include /etc/letsencrypt/options-ssl-apache.conf
</VirtualHost>
</IfModule>
```

No arquivo original (`teatro-backend.conf`, porta 80), o Certbot acrescenta o redirecionamento para HTTPS. Ele também ativa sozinho os módulos `ssl` e `rewrite`.

```apache
    RewriteEngine on
    RewriteCond %{SERVER_NAME} =api.teatromusicadosp.com.br
    RewriteRule ^ https://%{SERVER_NAME}%{REQUEST_URI} [END,NE,R=permanent]
```

> ℹ️ Como o `X-Forwarded-Proto` usa `%{REQUEST_SCHEME}`, ele passa a valer `https` automaticamente no VirtualHost 443. Nenhum ajuste manual é necessário.

> ⚠️ Daqui em diante, mudanças de configuração (limites, logs, porta) precisam ser feitas **nos dois arquivos**: no `.conf` (porta 80) e no `-le-ssl.conf` (porta 443).

## 2.5 Testar e recarregar o servidor web

```bash
# NGINX
sudo nginx -t && sudo systemctl reload nginx

# Apache2
sudo apache2ctl configtest && sudo systemctl reload apache2
```

## 2.6 Testar o domínio com HTTPS

```bash
curl https://api.teatromusicadosp.com.br/v1/
curl -I http://api.teatromusicadosp.com.br/v1/   # deve responder 301 redirecionando para https
```

Ou acesse `https://api.teatromusicadosp.com.br/v1/` no navegador e confirme que o cadeado aparece.

## 2.7 Verificar a renovação automática do certificado

O Certbot instala uma tarefa agendada (*systemd timer*) que renova o certificado antes de expirar. Confirme que ela está ativa:

```bash
sudo systemctl status certbot.timer
```

Para simular a renovação, sem renovar de verdade:

```bash
sudo certbot renew --dry-run
```

---

# Parte 3: Scripts do `package.json`

Os scripts são executados com `npm run <nome>` (ou `npm start` / `npm test`), **dentro do diretório do projeto**. A maioria depende das dependências de desenvolvimento, então rode-os na **VM de Dev** (instalada com `npm ci`) ou na sua máquina local, e não na VM de Prod (instalada com `--omit=dev`).

| Script | Comando executado | Para que serve | Precisa de devDependencies? |
|---|---|---|---|
| `start` | `cross-env NODE_ENV=dev nodemon server.js` | Desenvolvimento local com reinício automático | Sim |
| `test` | `mocha test/main.test.js` | Testes de integração (modelos e API) | Sim |
| `docker` | `node server.js` | Ponto de entrada do container Docker | Não |
| `launchpad` | `cross-env NODE_ENV=launchpad pm2 start server.js --name 'teatro' ...` | Legado. Não usar | Sim |
| `prod` | `cross-env NODE_ENV=prod pm2 start server.js --name 'teatro' ...` | Sobe a API em produção com o PM2 local | Sim (`cross-env`) |
| `pm2` | `pm2` (cópia local do projeto) | Atalho para o PM2 instalado no projeto | Não |
| `test:docs` | `mocha --exit test/docs/openapi.test.js` | Verifica se a documentação da API acompanha as rotas | Sim |
| `eslint` | `eslint --ignore-path .gitignore .` | Verifica o padrão de código | Sim |

### `npm start`: desenvolvimento local

```bash
npm start
```

Sobe a API com o **nodemon**, que reinicia o servidor sempre que um arquivo `.js` é alterado. Força `NODE_ENV=dev` por cima do `.env`: os e-mails só aparecem no console, e os links gerados usam `DEV_URL`. A porta é a do `PORT` no `.env` (padrão **8089**).

Use na sua máquina de desenvolvimento, com um `.env` local apontando para um MySQL local. **Não use no servidor**: o nodemon não é feito para produção, e no PM2 ele mascararia falhas da API.

> ℹ️ Para rodar com o ambiente `local`, em que os links usam `LOCAL_URL`, coloque `NODE_ENV=local` no `.env` (ou remova a linha) e execute `node server.js`. O `README.md` cita um `npm run dev`, mas esse script **não existe** no `package.json`.

### `npm test`: testes de integração

```bash
NODE_ENV=test npm test
```

Executa o Mocha a partir de `test/main.test.js`, que roda os testes de modelos (`test/model/`) e de API (`test/api/`). Os testes **gravam dados no banco** configurado no `.env` (criam usuários, teatros, peças etc.). Por isso:

- **Nunca** rode contra o banco de produção. Use um banco de testes dedicado (por exemplo, `teatro_node_test`) em um `.env` local.
- Use `NODE_ENV=test` para que os e-mails nem sejam impressos no console (`email.js` ignora o envio quando o ambiente é `test`).

> ⚠️ **Estado atual:** a suíte não roda como está. Os testes fazem `require("../../server.js")` esperando receber o `app` do Express e aguardam o evento `serverReady`, mas o `server.js` atual não exporta o `app` e emite `serverConfigReady`. Para voltar a funcionar, o `server.js` precisa de `module.exports = app;` e os nomes do evento precisam coincidir.

### `npm run docker`: entrada do container

```bash
npm run docker -- <ambiente> <porta> <commit>
# exemplo:
npm run docker -- prod 8090 460dfa1
```

Executa `node server.js` repassando os argumentos posicionais lidos pelo `app_config.js`: ambiente, porta e commit. É o comando usado no `CMD` do `Dockerfile`, que sobe a API na porta **8090**. Se as variáveis `NODE_ENV`, `PORT` ou `GIT_COMMIT` estiverem definidas (no ambiente ou no `.env`), elas têm prioridade sobre os argumentos.

> ⚠️ O `Dockerfile` atual usa a imagem `node:10-slim`, incompatível com as dependências atuais (`@aws-sdk/client-s3` v3, `mysql2` 3, `dotenv` 17). Antes de usar Docker, atualize a imagem base (por exemplo, para `node:24-slim`).

### `npm run prod`: produção com o PM2 local

```bash
npm run prod
```

Sobe o `server.js` no PM2 com `NODE_ENV=prod`, nome de processo `teatro` e data/hora nos logs. Faz o mesmo que o comando do passo 1.10, mas com limitações:

- Depende do `cross-env`, uma devDependency, então falha em instalações com `--omit=dev`, como a da VM de Prod.
- Força `NODE_ENV=prod` por cima do `.env`: se for executado na VM de Dev por engano, sobe a API **como produção**, enviando e-mails reais.
- Usa o PM2 **v3 local** do projeto, que conflita com o PM2 global (avisos de versão e lista de processos compartilhada).
- O processo fica registrado como `teatro`, não `teatro-backend`.

Por isso o tutorial usa o PM2 global diretamente, deixando o ambiente a cargo do `.env` (passo 1.10).

### `npm run launchpad`: legado

Igual ao `prod`, mas com `NODE_ENV=launchpad`. Esse ambiente **não é reconhecido** pelo `app_config.js`: não é prod (os e-mails não são enviados) e `getWebsiteURL()` retorna `undefined`, o que quebra os links de confirmação de e-mail e as URLs de arquivos. **Não use.**

### `npm run pm2`: atalho para o PM2 local

```bash
npm run pm2 -- list
npm run pm2 -- logs teatro
```

Executa a cópia do PM2 instalada em `node_modules`. Só faz sentido para gerenciar processos iniciados por `npm run prod` ou `npm run launchpad`. Com o setup deste tutorial, use o `pm2` global diretamente.

### `npm run test:docs`: documentação da API

A documentação é uma página **Swagger UI** servida pela própria API. Não há nada para gerar: com a API rodando, abra `/v1/docs` no navegador.

| Ambiente | Endereço |
|---|---|
| Máquina local | `http://localhost:8089/v1/docs` |
| VM de Dev | o domínio de Dev seguido de `/v1/docs` |
| VM de Prod | desligada (responde 404). Para ligar, coloque `SWAGGER_ENABLED=true` no `.env` e reinicie a API |

O documento OpenAPI, que pode ser importado no Postman ou no Insomnia, fica em `/v1/docs/openapi.json`.

> ⚠️ O botão *Execute* da página envia requisições reais, que alteram o banco do ambiente aberto.

Os campos e as permissões são lidos do código das rotas. Os textos ficam no `describeRoute()` de cada rota, em `api/`. Depois de criar ou alterar uma rota, rode:

```bash
npm run test:docs
```

O comando falha se alguma rota ou campo estiver sem descrição. Ele **não usa o banco de dados**, então pode ser executado em qualquer máquina com as dependências de desenvolvimento.

### `npm run eslint`: padrão de código

```bash
npm run eslint                 # apenas lista os problemas
npm run eslint -- --fix        # corrige automaticamente o que for possível
```

Verifica o código com a configuração `airbnb-base` e as regras de `.eslintrc.json` (indentação com **tabs**, aspas duplas, ponto e vírgula obrigatório), ignorando o que está no `.gitignore`.

> ℹ️ **Estado atual:** o projeto acumula cerca de 2.600 erros, a maioria de `indent` (o código usa espaços e a regra exige tabs). O `--fix` corrige cerca de 2.400 deles, mas gera um diff enorme: faça isso em um commit separado, só de formatação.

---

# Parte 4: Operação do dia a dia

## 4.1 Publicar uma atualização (deploy)

```bash
cd /var/www/teatro-backend
git pull                      # na VM de Dev, faça antes o checkout da branch desejada
npm ci --omit=dev             # na VM de Dev: npm ci
GIT_COMMIT=$(git rev-parse --short HEAD) pm2 restart teatro-backend --update-env
pm2 save
curl -s http://127.0.0.1:8089/v1/
```

O `--update-env` faz o PM2 aplicar o novo `GIT_COMMIT`. Confira o campo `commit` na resposta de `/v1/` para confirmar que a versão nova está no ar. Como a API roda em uma única instância, a interrupção é de poucos segundos.

Para mudar o `.env` (senha do banco, bucket etc.), edite o arquivo e rode `pm2 restart teatro-backend`: o `.env` é relido a cada reinício.

## 4.2 Comandos úteis

| Tarefa | Comando |
|---|---|
| Ver status do processo | `pm2 status` |
| Acompanhar logs ao vivo | `pm2 logs teatro-backend` |
| Reiniciar a API | `pm2 restart teatro-backend` |
| Painel de CPU e memória | `pm2 monit` |
| Ver o ambiente em execução | `curl -s http://127.0.0.1:8089/v1/` (campo `environment`) |
| Logs do NGINX | `sudo tail -f /var/log/nginx/teatro-backend.error.log` |
| Logs do Apache | `sudo tail -f /var/log/apache2/teatro-backend.error.log` |
| Status do MySQL | `sudo systemctl status mysql` |

## 4.3 Solução de problemas

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| `502 Bad Gateway` (NGINX) ou `503 Service Unavailable` (Apache) | A API não está rodando ou está em outra porta | `pm2 status` e `pm2 logs`. Confira se `PORT` no `.env` bate com a porta do proxy |
| `environment` errado em `/v1/` | O `NODE_ENV` do `.env` está errado, ou o PM2 guardou um `NODE_ENV` vindo do shell, que tem prioridade sobre o `.env` | Corrija o `.env`. Se não resolver: `pm2 delete teatro-backend`, confira que `echo $NODE_ENV` está vazio e repita o passo 1.10 |
| `db_online: false` em `/v1/` | Credenciais erradas ou host incorreto | Revise o `.env`. Use `TYPEORM_HOST="127.0.0.1"` e não `localhost`. Teste com `mysql -h 127.0.0.1 -u teatro_node_user -p` |
| `Cannot GET /` | Acesso sem o prefixo `/v1` | Use `/v1/...` |
| `413 Request Entity Too Large` no upload | Limite de tamanho do proxy | Confira `client_max_body_size` (NGINX) ou `LimitRequestBody` (Apache) |
| Upload falha com erro de storage no log | Credenciais do R2 ausentes ou `STORAGE_ENDPOINT` com `${...}` literal | Revise as variáveis `STORAGE_*` (passo 1.7) |
| `EACCES` ao gravar em `temp_uploads/` | Diretório com outro dono (por exemplo, clonado com `sudo`) | `sudo chown -R "$USER":"$USER" /var/www/teatro-backend` |
| E-mails não chegam na VM de Dev | Comportamento esperado | Em Dev os e-mails só aparecem em `pm2 logs teatro-backend` |
| `pm2 status` vazio | Comando rodado com `sudo` (lista do root) | Rode `pm2` sem `sudo` |
| Processo some após reboot | `pm2 startup` ou `pm2 save` não foram executados | Repita o final do passo 1.10 |

---

## Checklist final

- [ ] Sistema atualizado e fuso `America/Sao_Paulo`
- [ ] Node.js 24.x, PM2 global e MySQL instalados
- [ ] Banco `teatro_node` e usuário `teatro_node_user` restrito a `127.0.0.1`
- [ ] Repositório em `/var/www/teatro-backend` (Dev: na branch desejada)
- [ ] `.env` com `NODE_ENV=prod` (Dev: `NODE_ENV=dev`), `PORT=8089`, credenciais do banco e do storage, e `chmod 600`
- [ ] Dependências instaladas com `npm ci --omit=dev` (Dev: `npm ci`)
- [ ] Tabelas criadas (dump, Workbench ou sync)
- [ ] Processo `teatro-backend` online no PM2, com `environment` correto e `db_online: true` em `/v1/`
- [ ] PM2 configurado para iniciar no boot com o usuário comum (`pm2 startup` + `pm2 save`)
- [ ] Apenas **um** servidor web instalado (NGINX **ou** Apache2), com limite de upload de 12 MB
- [ ] Firewall (UFW) ativo liberando apenas SSH e o perfil do servidor web
- [ ] Portas 22, 80 e 443 liberadas no firewall do provedor de nuvem (se houver)
- [ ] DNS de `api.teatromusicadosp.com.br` (Dev: `dev.teatromusicadosp.com.br`) apontado para a VM
- [ ] Certificado SSL emitido e redirecionamento HTTP → HTTPS funcionando
