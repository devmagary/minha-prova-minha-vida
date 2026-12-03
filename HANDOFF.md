# Handoff Operacional — Minha Prova Minha Vida

Documento de continuidade técnica consolidado após a conclusão integral das **Ondas 1 a 4** (`SPEC.md` / `RoadMap.md` P1–P4) e verificação ponta a ponta na branch `main`.

---

## 1. Estado Atual e Último Ponto de Controle

Todas as fases originais (Fases 0 a 5) e todas as ondas da refatoração evolutiva (Ondas 1 a 4) estão concluídas e commitadas na branch `main`:

- **Onda 1 (`069cd51`):** `npm run dev:local`, compressão cliente de imagens `<= 350 KB`, cabeçalho em imagem (`customHeaderBase64`) no montador e Só Gabarito, atalhos LaTeX + matrizes no TipTap/Typst, autocompletar de matérias, inserção em massa por colagem tabular, stepper guiado de 4 etapas com autosave e 5 presets no modo Só Gabarito.
- **Onda 2 (`1ee1e28`):** exclusão de prova preservando `print_jobs` e notas, edição/arquivamento de turmas, alunos e PIN, numeração de páginas isolada por variação (`pypdf`) respeitando duplex par, marca d'água educativa horária atrás do bloco OMR, preview multipágina JSON/PNG e cotas Free Tier (`429`).
- **Onda 3 (`cc7789b`):** validação criptográfica HMAC-SHA256 via `crypto.subtle` no Middleware Edge, geração de `variationPin` aleatório (6 caracteres) por variação com exibição/exportação CSV-XLSX e validação na RPC `get_controlled_student_result` / `/api/public/result`.
- **Onda 4 (`53f0343`):** migration `0003_multi_teacher_pin_groups_quotas.sql` (RLS estrita por `owner_email`, `usage_quotas`, `exam_groups`, `exam_group_members`), isolamento completo em `apps/web/src/lib/store.ts` e todas as rotas `/api/**`, cadastro aberto, recuperação de senha e Google OAuth PKCE (`/login`, `/auth/callback`), sincronização imediata no Mobile Expo (`apps/mobile` com `expo-web-browser` e `mpmv://auth/callback`) e elaboração de provas em grupo com privacidade padrão.
- **Verificação e Crítico Independente Cego (Onda 5):** benchmarks reais, testes caixa-preta E2E e inspeção visual de 19 artefatos em `trabalho/critico-rodada-1/` aprovados com **`0 achados acima de "menor"`**.
- **Refatoração Mobile Expo SDK 58 + Expo Web + Prontidão de Produção (`b2d6900`..`3002eb2`, Ondas M1–M4 + Rodadas Cegas 1–3):**
  - Upgrade de `apps/mobile` para **Expo SDK `58.1.1`** / **`react@19.3.0`** / **`react-native@0.88.1`**, mantendo `apps/web` intacto em **`react@18.3.1`** (`next@14.2.28`) via `.npmrc` (`node-linker=isolated`, `!@types/react`, `!@types/react-dom`).
  - Persistência dividida por plataforma (`mobileStorage.native.ts` com SQLite 3 + `File/Directory` SDK 58; `mobileStorage.web.ts` com `localStorage` + serialização base64 de `blob:`), `imageCompression.ts` (`<= 350 KB`), `authCallback.ts`, `scannerQr.ts` (QR HMAC JS puro), reatividade imediata do badge na aba `Fila`, CORS em `apps/web/src/middleware.ts`, assets gerados (`icon`, `adaptive-icon`, `splash-icon`, `favicon`), `eas.json` e testes Vitest (`mobile-core.test.ts` + `native-runtime.test.ts` usando `node:sqlite`).
  - Aprovado por crítico cego independente na **Rodada 3** (`trabalho/critico-mobile-rodada-3/`): **`0 grave`, `0 médio`** (`APROVADO`).

---

## 2. Métricas Verificadas e Portões

- `.\node_modules\.bin\pnpm.cmd -r typecheck`: **3/3 pacotes** (`@mpmv/core`, `@mpmv/web`, `@mpmv/mobile`) sem erros.
- `.\node_modules\.bin\pnpm.cmd --filter @mpmv/core test`: **13/13 testes** aprovados (3 arquivos Vitest).
- `.\node_modules\.bin\pnpm.cmd --filter @mpmv/mobile test`: **8/8 testes** aprovados (`4/4` em `native-runtime.test.ts` + `4/4` em `mobile-core.test.ts`).
- `npx --yes expo-doctor` (em `apps/mobile`): **`20/20 checks passed. No issues detected!`**
- `expo export --platform all`: Android `.hbc` **`3.19 MB`**, iOS `.hbc` **`3.2 MB`**, Web JS **`1.82 MB`** (`12` chunks), Assets **`7.82 MB`** (`89` arquivos).
- `services\exam-engine\.venv\Scripts\pytest.exe services\exam-engine\tests -v`: **6/6 testes** aprovados (`5.05s`).
- `.\node_modules\.bin\pnpm.cmd --filter @mpmv/web build`: **19 páginas estáticas / 37 rotas** (+ Middleware `27.3 kB`) compiladas sem erros.
- **Benchmarks Web/Engine:** compilação PDF `227,6 ms` média / `236,7 ms` máx (SLA `< 1.500 ms`); preview multipágina `178,7 ms` média / `181,8 ms` máx (SLA `< 3.000 ms`); leitura OMR `118,3 ms` média / `126,7 ms` máx (SLA `< 1.200 ms`) com **`100%` de acurácia**; compressão Web `11.267,4 KB` -> `327,9 KB` (`<= 350 KB`).
- **Benchmarks & E2E Mobile (`390×844` — Rodada 3):** QR HMAC JS puro média **`0.133 ms`** / p99 **`0.38 ms`** (Vitest: média `0.144 ms` / p99 `0.361 ms`, SLA `< 5 ms`); upload+OMR E2E média **`183.55 ms`** / p99 **`234.67 ms`** (`100%` acurácia, compressão `593.4 KB` -> **`329.7 KB`** `<= 350 KB`, SLA `< 1.500 ms`); fila offline completa, vínculo avulso + discursiva (`2.50`), liberação `score_only`, CORS positivo/negativo e `console.error=0` / `uncaughtExceptions=0`.
- **Checklist físico em aparelho:** validação final de foco automático da câmera física, acionamento do flash LED e tela OAuth nativa deve ser realizada em bancada no dispositivo via **Expo Go (SDK 58)** ou build **EAS (`eas.json`)**.

---

## 3. Operação Local e Próximos Passos de Deploy (Free Tier)

1. **Execução local no Windows sem Docker:** rodar `npm run dev:local` na raiz para subir `services/exam-engine` (`.venv\Scripts\uvicorn.exe`) na porta `8000` e `apps/web` (`next dev`) na porta `3000`.
2. **Deploy em nuvem gratuito:**
   - Aplicar `supabase/migrations/0001` a `0003` no projeto **Supabase Free**, habilitar provedor Google OAuth apontando para `/auth/callback` (Web) e `mpmv://auth/callback` (Mobile).
   - Publicar `services/exam-engine` via `Dockerfile` em host gratuito (Render/Koyeb/HF Spaces) definindo `EXAM_ENGINE_SECRET`.
   - Publicar `apps/web` na **Vercel Hobby** definindo `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `DATABASE_URL`, `QR_HMAC_SECRET`, `SESSION_SECRET`, `EXAM_ENGINE_URL` e `EXAM_ENGINE_SECRET`.
