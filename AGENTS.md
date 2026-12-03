# AGENTS.md — Minha Prova Minha Vida

Este arquivo centraliza as regras de engenharia, arquitetura, convenções Git e registro de skills do projeto **Minha Prova Minha Vida**. Deve permanecer na raiz sem frontmatter YAML e abaixo de 24 KB (`24.000` bytes); se aproximar de `20 KB`, mover históricos antigos para `docs/SKILLS_LOG.md`.

---

## Visão Geral e Arquitetura

Plataforma particular de uso global para **elaboração de questões e provas, geração de PDFs com QR Code + OMR, correção rápida por câmera e consulta controlada de resultados pelos alunos**, sem créditos ou geração de questões por IA na v1.

### Stack Definida
- **Monorepo `pnpm` + Turborepo:**
  - `packages/core` (`@mpmv/core`): Regras compartilhadas em TypeScript puro (schemas Zod, 5 modos de layout, distribuição de notas com cadeado, avaliador MC/V-F/Discursiva, embaralhamento determinístico, codec QR com HMAC-SHA256 e política de liberação).
  - `apps/web` (**Next.js App Router + TypeScript + Tailwind**): Painel fechado do professor (Questões TipTap + KaTeX + imagens, Turmas/CSV/XLSX, Montador de Provas com preview, "Só Gabarito", Correções/Exportação) + Portal público controlado do aluno (`/resultado`).
  - `apps/mobile` (**Expo SDK 58 (`58.1.1`) / React `19.3.0` / RN `0.88.1` — Android, iOS e Expo Web**): Isolado de `apps/web` (`react@18.3.1`) via `.npmrc` (`node-linker=isolated`). Conexão automática zero-config com a Vercel (`EXPO_PUBLIC_APP_URL` em `eas.json` + detecção local + menu oculto de desenvolvedor por 5 toques na versão em `Conta`) e sincronização invisível de `qrVerificationKey` no login. Abas em linguagem escolar (`Corrigir`, `Envios` com badge reativo, `Provas` e `Conta`), fila offline (`mobileStorage.native.ts` SQLite 3 + `File/Directory` e `mobileStorage.web.ts`), leitura QR HMAC JS puro e vínculo de aluno/nota discursiva travada no teto da prova.
- **Banco de Dados, Auth e Storage (`supabase/`):** PostgreSQL + Row Level Security estrita por `owner_email` (com suporte a grupos de professores via `exam_groups`/`exam_group_members`) + Supabase Auth (E-mail/Senha, recuperação e Google OAuth PKCE) + Storage de imagens/espelhos OMR + RPC `get_controlled_student_result` com suporte a `variation_pin`. Desenvolvimento local reproduzível via `docker-compose.yml` ou execução nativa sem Docker (`npm run dev:local`).
- **Motor PDF e OMR (`services/exam-engine`):** Microserviço **Docker Python 3.12+/3.14 + FastAPI** com **Typst** (compilação instantânea de PDFs, paginação isolada por variação, marca d'água educativa horária e preview multipágina) e **OpenCV + ZXing** (leitura OMR via 4 fiduciais e homografia).

### Requisitos de Negócio Essenciais
- **Banco de questões privado por professor:** Múltipla Escolha (`2–8` alternativas), Verdadeiro/Falso (`1–8` itens), Discursiva (`0–50` linhas de texto e/ou caixa de desenho), imagens comprimidas (`<= 350 KB`), barra LaTeX visual, autocompletar de disciplinas e modo **"Só Gabarito"** (1, 2 ou 4 cartões por folha com cabeçalho em imagem e 5 presets).
- **5 modos de impressão PDF:** `Padrão 2 Colunas`, `Padrão 1 Coluna`, `Econômico`, **`Ultra-Compacto` (margens exatas de `0,5 cm` nos 4 lados)** e `Acessibilidade` (`14pt`), todos com override livre de família tipográfica, tamanho (`8–18pt`), papel (`A4`, `Carta`, `Ofício`, `A5`), margens, frente e verso (`duplex` com página par automática), posição do gabarito, idioma dos rótulos (`pt-BR`, `en`, `es`) e proteção anti-abuso (cotas Free Tier + marca d'água horária).
- **Controle de notas e provas em grupo:** Nota geral alvo da prova com **cadeado por questão**, V/F configurável e colaboração em grupo por código de convite mantendo enunciados de colegas ocultos por padrão até liberação explícita do criador.
- **Correção OMR Modo Duplo:** Provas nominais por turma (nome/matrícula no cabeçalho e no QR) ou avulsas (vínculo no scan), com fila offline e recorte auditável anotado.
- **Consulta do aluno em 4 níveis (sem conta de aluno):** `private`, `score_only`, `score_and_key`, `public_key` (com agendamento opcional `release_at`), validada por Código da Prova + Matrícula, PIN do aluno ou `variation_pin` aleatório por prova.

---

## Mapa de Pastas e Comandos

- `/` — Raiz do repositório, governança (`AGENTS.md`, `SPEC.md`, `.gitignore`, `skills-lock.json`), monorepo (`package.json`, `pnpm-workspace.yaml`, `turbo.json`, `.npmrc`, `tsconfig.base.json`, `.env.example`). Pasta `trabalho/` é ignorada no Git para evidências e benchmarks locais.
  - Comandos raiz: `npm run dev:local` (sobe `exam-engine` + `apps/web` no Windows sem Docker), `.\node_modules\.bin\pnpm.cmd -r typecheck`, `.\node_modules\.bin\pnpm.cmd --filter @mpmv/core test`.
- `/packages/core` (`@mpmv/core`) — Regras compartilhadas em TS puro: `src/schemas/{layout,question,release}.ts`, `src/grading/{scoreDistributor,evaluator}.ts`, `src/exam/{shuffler,qrCodec}.ts`, testes Vitest em `tests/`.
- `/supabase/migrations/` — Schema PostgreSQL (`0001_initial_schema.sql`, `0002_supabase_auth_allowlist.sql` e `0003_multi_teacher_pin_groups_quotas.sql` com RLS `owner_email`, `usage_quotas`, `exam_groups`, `variation_pin` e RPC atualizada).
- `/services/exam-engine/` — Microserviço FastAPI + Typst + OpenCV/ZXing (`app/main.py`, `app/models.py`, `app/qr_helper.py`, `app/pdf/{omr_geometry,richtext_to_typst,typst_builder}.py`, `app/omr/scanner.py`). Testes: `services\exam-engine\.venv\Scripts\pytest.exe services\exam-engine\tests -v`.
- `/apps/web/` — Painel Next.js 14 App Router (`src/lib/{auth,store,engine,quotas,imageCompression,mediaStorage}.ts`, `src/middleware.ts` com `crypto.subtle` + CORS para Expo Web/`ALLOWED_MOBILE_ORIGINS`, `src/app/api/**`, `/login` com cadastro/recuperação/Google OAuth, `/auth/callback`, `/questoes`, `/turmas`, `/avaliacoes/[id]` stepper 4 etapas, `/so-gabarito`, `/correcoes/[jobId]` e portal público `/resultado`). Build: `.\node_modules\.bin\pnpm.cmd --filter @mpmv/web build`.
- `/apps/mobile/` — App Expo SDK 58 Android/iOS/Web (`app/_layout.tsx`, `app/(auth)/login.tsx` com `expo-web-browser` OAuth `mpmv://auth/callback`, `app/(tabs)/{scanner,queue,exams,config}.tsx`, `src/lib/{settings,api,offlineQueue,imageCompression,mobileStorage,mobileStorage.native,mobileStorage.web,authCallback,scannerQr}.ts`, `assets/`, `eas.json`, `tests/{mobile-core,native-runtime}.test.ts`). Comandos: `.\node_modules\.bin\pnpm.cmd --filter @mpmv/mobile typecheck`, `.\node_modules\.bin\pnpm.cmd --filter @mpmv/mobile test`, `$env:EXPO_NO_TELEMETRY='1'; .\node_modules\.bin\pnpm.cmd --filter @mpmv/mobile exec expo export --platform all --output-dir ../../trabalho/expo-dist` e `npx --yes expo-doctor`.
- `/docker-compose.yml` — Ambiente local reproduzível (`postgres:16-alpine` + `exam-engine`).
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
| `find-skills` | Local (`~/.agents/skills`) | `C:\Users\devma\.agents\skills\find-skills\SKILL.md` | Descoberta, avaliação de qualidade e instalação de skills por domínio técnico | Executado `npx skills find` (nextjs, expo, supabase, fastapi, typst, opencv, vitest) e `npx skills add -a antigravity -y --copy` para `.agents/skills/` | Fase 0 (`chore(git)`, `chore(skills)`) |
| `agy-customizations` | Local (Antigravity built-in) | `C:\Users\devma\.gemini\antigravity\builtin\skills\agy-customizations\SKILL.md` | Consultar regras oficiais de descoberta, formato e limite de 24 KB para `AGENTS.md` | Estruturou este `AGENTS.md` único na raiz sem frontmatter e respeitando o limite de 24 KB | Fase 0 (`chore(git)`) |
| `turborepo-monorepo` | `find-skills` (`.agents/skills`) | `giuseppe-trisciuoglio/developer-kit@turborepo-monorepo` (4.3K installs) | Boas práticas de workspaces `pnpm`, `turbo.json` e `typecheck`/`test` pipeline | Aplicada no `turbo.json` (`tasks` com `^build` e inputs) e `pnpm-workspace.yaml`; adicionado `pnpm@9.15.4` em `devDependencies` raiz para execução estável no Windows | Fase 1 (`feat(core)`) |
| `vitest` | `find-skills` (`.agents/skills`) | `antfu/skills@vitest` (48.8K installs) | Padrões e configuração de testes unitários em TypeScript | Aplicada em `packages/core/vitest.config.ts` e 3 suítes (`13` testes passando: layout `0.5cm`, Nota Alvo com cadeado, shuffler, QR HMAC, 4 níveis) | Fase 1 (`feat(core)`) |
| `supabase-postgres-best-practices` | `find-skills` (`.agents/skills`) | `supabase/agent-skills@supabase-postgres-best-practices` (492.1K installs, oficial) | Modelagem Postgres, índices GIN/B-Tree, RLS e performance | Aplicada nas migrations `0001`/`0002` (índices em todas FKs, GIN `tsvector`/`pg_trgm`, RLS com `(select ...)` otimizado e RPC `SECURITY DEFINER` com `set search_path = ''`) | Fase 1 (`feat(db)`) |
| `fastapi` | `find-skills` (`.agents/skills`) | `fastapi/fastapi@fastapi` (16.1K installs, oficial) | Estruturação do microserviço Python `services/exam-engine` | Aplicada em `services/exam-engine/app/main.py` e `app/models.py` (endpoints Pydantic v2, respostas streaming PDF/PNG e health check) | Fase 2 (`feat(pdf)`) |
| `typst` | `find-skills` (`.agents/skills`) | `lucifer1004/claude-skill-typst@typst` (2.2K installs) | Sintaxe Typst, margens de `0,5 cm`, fontes, paginação duplex e SVG | Aplicada em `app/pdf/{typst_builder,richtext_to_typst,omr_geometry}.py`: 5 presets (incl. `ultra_compact` `0,5cm`), `#pagebreak(to: "odd")`, LaTeX->Typst e cartões OMR `1/2/4` por folha (`3/3` testes PDF) | Fase 2 (`feat(pdf)`) |
| `computer-vision-opencv` | `find-skills` (`.agents/skills`) | `mindrally/skills@computer-vision-opencv` (4K installs) | Limiarização adaptativa, detecção de contornos fiduciais e homografia OMR | Aplicada em `services/exam-engine/app/omr/scanner.py`: multi-pass `zxingcpp` + CLAHE, detecção de 4 quadrados fiduciais via `adaptiveThreshold`/`Otsu`/`minAreaRect`, `warpPerspective`, leitura adaptativa de bolhas e crop auditável (`POST /v1/omr/grade`, E2E rotacionado 4° passando) | Fase 3 (`feat(omr)`) |
| `vercel-react-best-practices` | `find-skills` (`.agents/skills`) | `vercel-labs/agent-skills@vercel-react-best-practices` (916.6K installs, oficial) | Performance React/Next.js e eliminação de waterfalls | Aplicada em `apps/web/src/app/**`: fetches paralelos (`Promise.all`) em montador/turmas, `useMemo` no distribuidor de notas, `immediatelyRender: false` no TipTap e `react@18.3.1` fixada | Fase 4 (`feat(web)`) |
| `nextjs-app-router-patterns` | `find-skills` (`.agents/skills`) | `wshobson/agents@nextjs-app-router-patterns` (34.4K installs) | Server Components, Route Handlers e rotas públicas/autenticadas | Aplicada em `apps/web/src/middleware.ts` (Edge-safe), Route Handlers (`force-dynamic`, allowlist cookie + Bearer + `/api/public/result`) e todas as rotas PT-BR (`next build` 15/15 páginas OK) | Fase 4 (`feat(web)`) |
| `vercel-react-native-skills` | `find-skills` (`.agents/skills`) | `vercel-labs/agent-skills@vercel-react-native-skills` (284K installs, oficial) | Boas práticas de React Native / listas e performance no celular | Aplicada em `apps/mobile`: Expo SDK `58.1.1` (`react@19.3.0`) isolado de `apps/web` (`react@18.3.1`) via `.npmrc` `node-linker=isolated`, `FlatList`, `Pressable`, `StyleSheet.create` e suítes Vitest (`8/8`) | Fase 5 & Mobile SDK 58 |
| `expo-router` | `find-skills` (`.agents/skills`) | `expo/skills@expo-router` (34.8K installs, oficial) | Navegação por abas/rotas no app Android e iOS com Expo Router | Aplicada em `apps/mobile/app/{_layout,index}.tsx`, `(auth)/login.tsx` e `(tabs)/_layout.tsx` (`Scanner`, `Fila Offline`, `Provas`, `Config`) | Fase 5 (`feat(mobile)`) |
| `expo-native-ui` | `find-skills` (`.agents/skills`) | `expo/skills@expo-native-ui` (39.9K installs, oficial) | Componentes nativos de interface Expo Android/iOS | Aplicada em `apps/mobile/app/(tabs)/scanner.tsx` (`CameraView` QR+OMR, `react-native-safe-area-context`, modal de vínculo rápido e nota discursiva) | Fase 5 (`feat(mobile)`) |
| `expo-data-fetching` | `find-skills` (`.agents/skills`) | `expo/skills@expo-data-fetching` (34.7K installs, oficial) | Sincronização de dados e fila offline no app Expo | Aplicada em `apps/mobile/src/lib/{offlineQueue,api,settings}.ts` (SQLite `scan_queue` offline, gate de hidratação, 4 estados de tela e auto-sync via `NetInfo`) | Fase 5 (`feat(mobile)`) |
| `spec-architect` | Local (`~/.gemini/config/skills`) | `C:\Users\devma\.gemini\config\skills\spec-architect\SKILL.md` | Entrevistas de arquitetura e auditoria para evolução Web + Mobile | Gerou `SPEC.md` (Parte 1: Web/Engine P1–P4; Parte 2: Mobile SDK 58 M1–M4; Parte 3: Experiência Escolar Zero-Config U1–U4), validados por críticos cegos independentes incl. persona de professora leiga (`0 grave`, `0 médio`) | Fases P1–P4, M1–M4 & U1–U4 |
