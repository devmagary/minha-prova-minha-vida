# AGENTS.md — Minha Prova Minha Vida

Este arquivo centraliza as regras de engenharia, arquitetura, convenções Git e registro de skills do projeto **Minha Prova Minha Vida**. Deve permanecer na raiz sem frontmatter YAML e abaixo de 24 KB (`24.000` bytes); se aproximar de `20 KB`, mover históricos antigos para `docs/SKILLS_LOG.md`.

---

## Visão Geral e Arquitetura

Plataforma particular de uso global para **elaboração de questões e provas, geração de PDFs com QR Code + OMR, correção rápida por câmera e consulta controlada de resultados pelos alunos**, sem créditos ou geração de questões por IA na v1.

### Stack Definida
- **Monorepo `pnpm` + Turborepo:**
  - `packages/core` (`@mpmv/core`): Regras compartilhadas em TypeScript puro (schemas Zod, 5 modos de layout, distribuição de notas com cadeado, avaliador MC/V-F/Discursiva, embaralhamento determinístico, codec QR com HMAC-SHA256 e política de liberação).
  - `apps/web` (**Next.js App Router + TypeScript + Tailwind**): Painel fechado do professor (Questões TipTap + KaTeX + imagens, Turmas/CSV/XLSX, Montador de Provas com preview, "Só Gabarito", Correções/Exportação) + Portal público controlado do aluno (`/resultado`).
  - `apps/mobile` (**Expo React Native — Android e iOS**): Scanner OMR em tempo real com leitura imediata de QR, correção online e **Fila Offline SQLite** para salas sem internet, vínculo rápido em provas avulsas, lançamento de notas discursivas e controle rápido de liberação.
- **Banco de Dados, Auth e Storage (`supabase/`):** PostgreSQL + Row Level Security (allowlist restrita ao e-mail autorizado do professor) + Storage de imagens/espelhos OMR + RPC `get_controlled_student_result`. Desenvolvimento local reproduzível via `docker-compose.yml` (`postgres:16-alpine`).
- **Motor PDF e OMR (`services/exam-engine`):** Microserviço **Docker Python 3.12 + FastAPI** com **Typst** (compilação instantânea de PDFs) e **OpenCV + ZXing** (leitura OMR via 4 fiduciais e homografia).

### Requisitos de Negócio Essenciais
- **Banco de questões 100% privado:** Múltipla Escolha (`2–8` alternativas), Verdadeiro/Falso (`1–8` itens), Discursiva (`0–50` linhas de texto e/ou caixa de desenho), imagens redimensionáveis, fórmulas LaTeX e modo **"Só Gabarito"** (1, 2 ou 4 cartões por folha).
- **5 modos de impressão PDF:** `Padrão 2 Colunas`, `Padrão 1 Coluna`, `Econômico`, **`Ultra-Compacto` (margens exatas de `0,5 cm` nos 4 lados)** e `Acessibilidade` (`14pt`), todos com override livre de família tipográfica, tamanho (`8–18pt`), papel (`A4`, `Carta`, `Ofício`, `A5`), margens, frente e verso (`duplex` com página par automática), posição do gabarito e idioma dos rótulos (`pt-BR`, `en`, `es`).
- **Controle de notas:** Nota geral alvo da prova com **cadeado por questão** (redistribuição automática das destravadas mantendo a soma exata) + alternância para soma livre + V/F configurável (`proporcional por item` ou `tudo-ou-nada`).
- **Correção OMR Modo Duplo:** Provas nominais por turma (nome/matrícula no cabeçalho e no QR) ou avulsas (vínculo no scan), com fila offline e recorte auditável anotado.
- **Consulta do aluno em 4 níveis (sem conta de aluno):** `private`, `score_only`, `score_and_key`, `public_key` (com agendamento opcional `release_at`), validada por Código da Prova + Matrícula/PIN.

---

## Mapa de Pastas e Comandos

*(Será atualizado a cada fase concluída.)*

- `/` — Raiz do repositório, governança (`AGENTS.md`, `.gitignore`) e scripts globais (`pnpm`).
- `/.agents/skills/` — Skills locais do projeto instaladas via `find-skills` (versionadas no Git).

---

## Regras Obrigatórias de Git e Commits

1. **Commit atômico obrigatório em TODA alteração verificada:** nenhuma etapa/alteração deve terminar com arquivos pendentes no `git status`.
2. **Branch principal:** trabalhar diretamente na branch `main`.
3. **Formato:** **Conventional Commits em Português (PT-BR)**:
   - Prefixos: `feat(escopo):`, `fix(escopo):`, `chore(escopo):`, `docs(escopo):`, `test(escopo):`, `refactor(escopo):`.
   - Escopos recomendados: `git`, `skills`, `agents`, `monorepo`, `core`, `db`, `pdf`, `omr`, `engine`, `web`, `mobile`.
   - Exemplo: `feat(pdf): adiciona modo ultra-compacto com margens de 0.5cm no Typst`.
4. **Verificação antes de commitar:** sempre rodar os testes/typecheck/builds da camada alterada (ou checagem estrutural no caso de documentação/configuração) e `git status` antes do `git commit`.

---

## Protocolo de Uso de Skills (`find-skills` e Locais)

1. Antes de implementar cada camada (`monorepo/tests`, `db/supabase`, `exam-engine/typst/opencv`, `web/nextjs`, `mobile/expo`), consultar a skill local [find-skills](C:/Users/devma/.agents/skills/find-skills/SKILL.md) usando `npx skills find <termo>`.
2. **Critério de instalação automática no projeto:** instalar em `.agents/skills/` (sem `-g`, versionado no Git) apenas skills de **fontes confiáveis/oficiais** (`vercel-labs`, `anthropics`, `supabase`, `expo`, `microsoft`, etc.) ou com **>= 1.000 instalações** e repositório com **>= 100 estrelas**. Rejeitar fontes desconhecidas de baixa adoção.
3. **Anotação obrigatória neste arquivo:** toda skill consultada/aplicada — seja **local do ambiente** (ex.: `find-skills`, `react-best-practices`, `modern-web-guidance`, `verification`, etc.) ou **instalada em `.agents/skills/` via `find-skills`** — deve ser registrada na tabela abaixo informando **para que foi usada** e **como foi aplicada no projeto**.

---

## Registro de Skills Utilizadas

| Skill | Origem | Caminho / Pacote | Para que foi usada | Como foi aplicada no projeto | Fase / Commit |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `find-skills` | Local (`~/.agents/skills`) | `C:\Users\devma\.agents\skills\find-skills\SKILL.md` | Descoberta, avaliação de qualidade e instalação de skills por domínio técnico | Definiu protocolo `npx skills find`/`add` e critério de confiabilidade (>=1K installs / fontes oficiais) em `.agents/skills/` | Fase 0 (`chore(git)`) |
| `agy-customizations` | Local (Antigravity built-in) | `C:\Users\devma\.gemini\antigravity\builtin\skills\agy-customizations\SKILL.md` | Consultar regras oficiais de descoberta, formato e limite de 24 KB para `AGENTS.md` | Estruturou este `AGENTS.md` único na raiz sem frontmatter e respeitando o limite de 24 KB | Fase 0 (`chore(git)`) |
