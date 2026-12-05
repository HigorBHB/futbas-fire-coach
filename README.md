# Fire Coach (Futbas) — Painel de Treino Digital para Futsal

Painel de treino digital para futsal: **gestão, planejamento e acompanhamento de sessões esportivas**, com cadastro de jogadores, questionários pré/pós-treino e sincronização com planilhas.

Desenvolvido para a **Associação Desportiva Jaraguá (Jaraguá Futsal)** e usado pela **Seleção Brasileira de Futsal**.

> Projeto da [SPARK Technology & Innovation](https://sparkoffuture.com/), startup de Jaraguá do Sul (SC) incubada no NOVALE Hub.

- **Demo ao vivo:** https://futbas-frontend.onrender.com

## O que o sistema faz

- **Gestão de treinos e jogadores** — sessões, elencos e histórico
- **Questionários pré/pós-treino** — coleta de respostas dos atletas
- **Totem** — interface para uso no local de treino
- **Sincronização com Google Sheets** — dados dos treinos espelhados em planilhas
- **Módulo Combate (ARES)** — acompanhamento específico de combate

## Stack

- **Frontend:** JavaScript, HTML, CSS (app estático em `legacy/`)
- **Backend:** Python, Flask
- **Dados:** Google Sheets, Firebase / Firestore
- **Deploy:** Render (`render.yaml`)

## Estrutura

| Pasta | Função |
|---|---|
| `legacy/` | Frontend estático atual (`index.html`, `totem.html`, `js/`, jogadores e perguntas) |
| `backend/legacy/` | API Flask + sincronização Google Sheets (`app.py`, `sheets_sync.py`) |
| `combate/` | Módulo ARES |
| `platform/` | Espaço para multi-tenant, Firestore e APIs novas |
| `docs/` | Deploy (`docs/deploy-render.md`), Firebase (`docs/firebase-setup.md`) |

Na raiz, `index.html` só **redireciona** para `legacy/index.html` para não quebrar links antigos.

## Desenvolvimento local

**Backend**

```bash
cd backend/legacy
pip install -r requirements.txt
python app.py
```

**Frontend** — sirva a pasta `legacy/` (ou a raiz, que redireciona):

```bash
npx serve .
# ou: python -m http.server 8000
```

Abra `http://localhost:3000/legacy/` ou `http://localhost:8000/legacy/index.html` conforme a porta.

Credenciais Google: veja `backend/legacy/README.md`. Login Firebase + Firestore no painel: `docs/firebase-setup.md`.

## Deploy (Render)

Resumo em [`docs/deploy-render.md`](docs/deploy-render.md): Web Service apontando para `backend/legacy/`, Static Site com **publish directory** `legacy`.

## Atenção

A senha de saída do questionário está como placeholder (`SUA_SENHA_AQUI`) em `legacy/js/screens/questionnaire.js`. Recoloque a senha original no seu ambiente local.

## Licença

Uso privado.
