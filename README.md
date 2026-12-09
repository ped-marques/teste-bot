# Teste Bot - Login simples

App Node.js + Express + SQLite (`node:sqlite`) com front em React/Vite, login por cookie de sessão e logout.

## Usuário de teste
- **Usuário:** `admin`
- **Senha:** `123456`

O usuário é criado automaticamente no primeiro start, com a senha já gravada como hash (scrypt + salt).

## Como rodar
1. Instale as dependências:
   ```bash
   npm install
   ```
2. Ambiente de desenvolvimento (API + front):
   ```bash
   npm run dev
   ```
   - Front: http://localhost:5173
   - API: http://localhost:3000
3. Produção (build + servidor único):
   ```bash
   npm run build
   npm start
   ```
   Acesse: http://localhost:3000

Requisitos: Node.js 22.5+ (usa o módulo nativo `node:sqlite`).

## O que faz
- Tela de login (usuário e senha)
- Validação no backend com SQLite
- Sessão por cookie `HttpOnly` (`SameSite=Lax`, 24h)
- Tela "Usuário logado" com nome do usuário e botão **Sair** (logout)
- Sessão de 24h validada também no servidor: token vencido é recusado (401) e apagado do banco

## API

### `POST /api/login`
Autentica o usuário e cria a sessão.

- Corpo (JSON): `{ "username": "admin", "password": "123456" }`
- `200`: `{ "user": { "id": 1, "username": "admin", "name": "Administrador" } }` + `Set-Cookie: session=...`
- `400`: `{ "error": "Informe usuário e senha." }`
- `401`: `{ "error": "Usuário ou senha inválidos." }`

### `GET /api/me`
Retorna o usuário da sessão atual (cookie `session`).

- `200`: `{ "user": { "id": 1, "username": "admin", "name": "Administrador" } }`
- `401`: `{ "error": "Não autenticado." }`

### `POST /api/logout`
Apaga a sessão no banco e expira o cookie. Não exige corpo.

- `200`: `{ "ok": true }`

## Segurança
- Senhas são gravadas como `salt:hash` (scrypt, 64 bytes, salt aleatório de 16 bytes) e comparadas com `crypto.timingSafeEqual`. Não há senha em texto puro no banco.
- Sessão em cookie `HttpOnly` com token aleatório de 32 bytes e `SameSite=Lax`, válida por 24h no cliente e no servidor.
- O cookie recebe `Secure` quando `NODE_ENV=production` (ou `COOKIE_SECURE=true`). Em HTTP local o `Secure` fica desligado de propósito, senão o navegador descarta o cookie; em produção o app deve estar atrás de HTTPS.
- Cookie malformado é tratado como "sem sessão" (401 em `/api/me`, no-op em `/api/logout`), sem erro 500 nem stack trace na resposta.
- Para uso real: servir atrás de HTTPS, adicionar rate limit no login e CSP.
