# Huginn & Muninn

Gestão cultural e educacional de projetos, com prestação de contas. É **um programa só com duas caras**:

- **Huginn** é a administração: métricas, relatórios, locais, colaboradores, calendário e alertas.
- **Muninn** é o app de campo dos colaboradores: chamada, fotos, eventos e relatório do mês.

A entrada é feita pelo [Janus](https://github.com/pandaktwok/janus), o ponto único de login. Este programa não tem tela de senha própria.

> Antes chamado **Sistema de Gestão Cultural e Educação** (`app-gestao-cultural-educacao`).

## O que ele faz

- **Chamada e frequência:** presença e ausência por encontro, com percentual de assiduidade e registro de desistências.
- **Fotos de encontros e eventos,** com data, horário e local.
- **Relatório mensal guiado:** atividades, público beneficiário, indicadores, monitoramento, dificuldades, resultados e curadoria de fotos. Fica liberado depois da primeira visita registrada no mês.
- **PDF oficial em A4** gerado no servidor, com capa, indicadores, nominata, fotos, chamada e assinaturas.
- **Painel da administração:** métricas da rede, central de alertas, relatórios mensal geral e anual, auditoria, locais, colaboradores, calendário e questionários.
- **Certificados** com validação por QR code.
- **Google Drive:** pastas e envio de fotos e relatórios.
- **App no celular** (PWA), com suporte a uso sem internet.

## Novidades (novembro de 2026)

- Login único pelo Janus, com passe de curta duração.
- **Um código, vários projetos:** cada projeto tem o seu banco (`data/projects/<projeto>/app.db`) e a sua configuração.
- Marcas Huginn e Muninn. Quando o projeto tem logomarca, é ela que aparece no topo e na barra.
- Locais, colaboradores, módulos e perguntas do relatório configurados no Janus.
- Estatísticas por período para a visão geral do Janus.
- Termos revistos: "Colaborador" e "Local".

## Atualizar uma instalação antiga

**Atenção:** a versão nova **não lê** o banco único da versão anterior (`prod.db`). Os projetos começam vazios; o arquivo antigo continua no volume, intacto.

1. Faça um backup do volume `sqlite_data` e das pastas `backend/uploads` e `backend/config`.
2. Tenha o Janus no ar.
3. Complete o `.env` com as variáveis novas (veja abaixo). Sem elas o Docker para antes de trocar os contêineres.
4. Atualize e suba:

```bash
git pull
docker compose up -d --build
```

Nunca use `docker compose down -v`: o `-v` apaga os volumes.

## Produção com Docker

Copie `.env.example` para `.env` e preencha:

| Variável | O que é |
|---|---|
| `JWT_SECRET` | Chave das sessões e das configurações cifradas. Em uma instalação existente, **mantenha a mesma** |
| `JANUS_SHARED_SECRET` | O mesmo valor configurado no Janus |
| `JANUS_URL` | Endereço público do Janus |
| `FRONTEND_URL` | Endereço público das telas |
| `NEXT_PUBLIC_API_URL` | Endereço público da API, terminando em `/api` |
| `GOOGLE_DRIVE_PARENT_FOLDER_ID` | Opcional |

```bash
docker compose up -d --build
```

A API usa a porta 4000 e as telas a 3000, abertas só dentro do servidor. Publique as duas com HTTPS pelo servidor web dele (para abrir direto na rede, defina `BIND_IP=0.0.0.0`).

## Desenvolvimento

Node.js 20 ou mais novo.

```bash
cd backend
npm install
npm run dev
```

```bash
cd frontend
npm install
npm run dev -- -p 3100
```

O `backend/.env` precisa de `JANUS_SHARED_SECRET` igual ao do Janus. A API sobe em `http://localhost:4000/api`; entre sempre pelo Janus.

## PDF oficial dos relatórios

É gerado no **backend** com a pasta `backend/sccs-docs`: capa, resumo com indicadores, nominata em 2 ou 3 colunas, seções 3 a 6, fotos 2×2, registro diário de chamada e assinaturas. As logomarcas e o rodapé do documento seguem o padrão fixo da Sociedade Cultural Cruzeiro do Sul.

O Docker já instala o que é preciso. Em uma máquina de desenvolvimento:

```bash
pip install playwright pillow
python -m playwright install chromium
```

Variáveis opcionais: `PYTHON_BIN` e `SCCS_DOCS_DIR`. Sem o gerador, o app cria uma versão simplificada do PDF no próprio aparelho. As diferenças em relação à skill original estão em `backend/sccs-docs/EXTENSOES-DO-APP.md`.

## Tecnologias

Next.js e React nas telas; Node.js, Express, TypeScript e Prisma com SQLite na API.

## Licença

MIT.
