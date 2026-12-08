# Handoff Operacional — Minha Prova Minha Vida

Documento de continuidade técnica consolidado na branch `main` para retomada limpa após mudança do workspace local para fora do OneDrive.

---

## 1. Estado Atual na Branch `main`

- **V1 completa (Fases 0–5 + Ondas 1–4 + Mobile SDK 58 + Experiência Escolar Zero-Config):** concluída e auditada.
- **Onda V2.1 (`bc90647`) — Motor OMR em Rust/WASM + PWA Offline + Correção Mobile-First + Lote PC:**
  - `packages/omr-core-rs` compilado para `apps/web/public/wasm/` (`build:wasm`) e executado no navegador via Web Worker (`/workers/omr.worker.js`).
  - Fila offline IndexedDB (`apps/web/src/lib/offlineDb.ts`), página `/corrigir` (câmera com auto-captura + galeria) e lote em `/correcoes/[jobId]`.
  - App legado `apps/mobile/` (Expo) aposentado definitivamente; aprovado por Crítico Cego V2.1 (`0 grave`, `0 médio`).
- **Onda V2.2 (`28aedc4` + `d4d120e`) — Microserviço Único Rust (`Axum` + `Typst 0.13` + `omr-core-rs`):**
  - `services/exam-engine/` unifica geração de PDFs, preview multipágina (`typst-render`), auditoria (`lopdf`) e OMR HTTP (`vendor/omr-core-rs` via `scripts/sync-omr-vendor.mjs`).
  - Python/FastAPI/OpenCV removidos definitivamente; `typst-kit` ajustado sem `packages` para build Linux/Render Free sem `openssl-sys`/`pkg-config` (`d4d120e`).
  - Aprovado por Crítico Cego V2.2 (`0 grave`, `0 médio`).
- **Hotfixes de Produção pós-V2.2 (`3a0bff9`..`2fa6242`):**
  - **`MPMV2:` (`3a0bff9`, `c4e0a59`):** formato compacto assinado com HMAC-SHA256 (< 130 chars para 40 questões MC; < 300 chars para 40 mistas), retrocompatível com `MPMV1:` em todos os fluxos de leitura/validação (`@mpmv/core`, `omr-core-rs` WASM e servidor Render).
  - **OMR 2 colunas + caneta azul + encaixe de folha (`c4e0a59`, `24e54bd`):** grid OMR de 2 colunas para 17–60 questões, ajuste automático de largura por folha (`1/2/4` cartões), fallback de contraste relativo para traço em caneta azul e teste round-trip real de 40 questões (`8/8` em `services/exam-engine`).
  - **Inputs numéricos no mobile + 60 questões no Só Gabarito (`2fa6242`):** componente `<NumericInput>` substituindo `<input type="number">` em `/avaliacoes/[id]` e `/so-gabarito`, limite do Só Gabarito ampliado para 60 questões e cache PWA atualizado (`v3`).
- **Onda V2.3 — Passo 1 (`packages/core`):**
  - Agregador pedagógico des-embaralhado por questão e distratores implementado em `packages/core/src/grading/analytics.ts` e exportado em `packages/core/src/index.ts`, com testes em `packages/core/tests/analytics.test.ts` (`16/16` testes passando no `@mpmv/core`).

---

## 2. Arquivos Locais Não Versionados (Preservar ao Mover Pasta)

Ao mover o repositório para fora do OneDrive (ex.: `C:\dev\minha-prova-minha-vida`), preservar manualmente os itens ignorados pelo `.gitignore`:
1. `.env` (variáveis de ambiente locais).
2. `trabalho\` (evidências, benchmarks e `relatorio-verificacao-v2.md`).
3. `apps\web\.local-storage\` (se existir no workspace local).
4. Arquivos soltos na raiz se desejar manter: `Sugestões do aplicativo..txt` e `erro.md`.

*(Recomendação: evitar copiar `node_modules/`, `.next/`, `.turbo/` e `target/`; rodar `npx pnpm@9.15.4 install` na pasta nova.)*

---

## 3. Próximos Passos Imediatos (Retomada)

1. **Melhoria solicitada na tela `/correcoes/[jobId]` (antes/junto da V2.3):**
   - Exibir o **motivo detalhado e os números das questões** que acionaram o selo `Conferir` (ex.: em branco, dupla marcação ou discursiva pendente).
   - Adicionar botão **`Confirmar Conferência`** (e selo verde **`Conferida`**) para dar baixa após checar `Ver Recorte` (também funcionando no modo Só Gabarito).
2. **Onda V2.3 — Passo 2 (APIs em `apps/web`):**
   - Adicionar `listExamJobsWithDetails(examId, ownerEmail)` em `apps/web/src/lib/store.ts`.
   - Criar `apps/web/src/app/api/jobs/[jobId]/analytics/route.ts` (`?format=json|csv|xlsx`).
   - Criar `apps/web/src/app/api/exams/[id]/analytics/route.ts` (`?format=json|csv|xlsx`).
3. **Onda V2.3 — Passo 3 (UI Responsiva `< 667px`):**
   - Aba `"Análise Pedagógica"` em `apps/web/src/app/correcoes/[jobId]/page.tsx`.
   - Relatório comparativo entre turmas em `apps/web/src/app/avaliacoes/[id]/relatorio/page.tsx` + links em `/avaliacoes/[id]` e `/avaliacoes`.
4. **Portão Final V2.3:**
   - Script `trabalho/e2e_v2_3_gate.mjs` + auditoria visual responsiva (`360×640` a `1280×800`) + Crítico Cego V2.3 (`0 grave`, `0 médio`) + atualização final de `AGENTS.md` e `RoadMap.md` + `git push origin main`.
