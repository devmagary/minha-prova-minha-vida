# Roadmap Priorizado — Minha Prova Minha Vida

> **Status Atual (2026-12-04):** **Toda a V1 está concluída e em produção 100% Free Tier** na branch `main` (`df5d7eb`):
> - **V1 Web & Motor (Ondas P1–P4, 14 itens):** concluídas e verificadas com parecer do crítico independente cego (`0 achados acima de "menor"`).
> - **V1 Mobile & Experiência Escolar Zero-Config (M1–M4 e U1–U4):** app Expo SDK 58 (`Android`, `iOS` e `Web`), conexão automática com a Vercel, fila offline SQLite e validação por persona de professora leiga (`0 grave`, `0 médio`).
> - **Produção & APK Local:** Vercel (`https://minha-prova-minha-vida.vercel.app`), Supabase (`sa-east-1`, 14 tabelas com RLS ativo), Render (`exam-engine`) e script local de compilação do APK Android (`scripts/build-apk-local.ps1`), testados ponta a ponta em emulador Android real.
> - **Próximo Ciclo:** **V2** — Correção 100% offline no celular com núcleo Rust puro, substituição definitiva do servidor Python por motor único em Rust e relatórios pedagógicos por questão.

Este roadmap organiza as melhorias e evoluções solicitadas para o projeto **Minha Prova Minha Vida** a partir de dois critérios objetivos aplicados sobre a arquitetura atual do monorepo: **dificuldade técnica de implementação** e **risco de quebrar a produção** nos fluxos já consolidados de autenticação, banco PostgreSQL, geração de PDF, leitura OMR e interfaces Web e Mobile.

---

## Matriz de Classificação por Dificuldade e Risco

| Faixa | Critério Geral | Itens Cobertos |
| :--- | :--- | :--- |
| **P1** | Baixa dificuldade técnica e baixo risco em produção | Cabeçalho em imagem, autocompletar de matérias, atalhos LaTeX, inserção em massa por colagem, presets no Só Gabarito |
| **P2** | Baixa a média dificuldade técnica e risco médio em produção | Exclusão de prova, edição de aluno/turma/PIN, paginação por prova no PDF, preview multipágina, proteção contra uso indevido e marca d'água por hora |
| **P3** | Média dificuldade técnica e risco médio a alto em produção | PIN aleatório por prova, ajuste da tela inicial sem atalho de aluno com telas de registro e recuperação de senha |
| **P4** | Alta dificuldade técnica e risco crítico em produção | Login completo com recuperação de senha e Entrar com o Google, elaboração de prova em grupo de professores com privacidade padrão |

---

## Faixa P1 — Baixa Dificuldade Técnica e Baixo Risco em Produção

Itens isolados em interface, leitura de dados existentes ou aproveitamento direto de estruturas já implementadas no backend e no motor Python, sem alteração destrutiva de schema nem de políticas de acesso.

### 1. Cabeçalho em formato de imagem
* **Classificação e Justificativa:** Prioridade P1, com dificuldade técnica baixa e risco baixo de regressão. O campo `customHeaderBase64` já existe em `apps/web/src/lib/types.ts`, em `services/exam-engine/app/models.py` e na função `_build_header_typst` em `services/exam-engine/app/pdf/typst_builder.py`, restando apenas expor o envio e a pré-visualização na interface Web.
* **Camadas Envolvidas:** `apps/web`, utilizando de forma passiva a renderização já pronta em `services/exam-engine`.
* **Pontos de Atenção e Dependências:** Validar formatos PNG, JPEG ou SVG e limitar o tamanho máximo da imagem em base64 no cliente e na API para evitar lentidão ao gravar `header_config` no PostgreSQL ou no armazenamento JSON local, oferecendo ainda botão de remoção para voltar ao cabeçalho textual padrão.

### 2. Sugestão ou autocompletar de matérias já cadastradas
* **Classificação e Justificativa:** Prioridade P1, com dificuldade técnica baixa e risco baixo em produção. As questões já armazenam `subjects` em coluna array indexada por GIN em `supabase/migrations/0001_initial_schema.sql`, sem qualquer impacto em contratos de PDF ou OMR.
* **Camadas Envolvidas:** `apps/web`.
* **Pontos de Atenção e Dependências:** Extrair os termos distintos em `apps/web/src/lib/store.ts` ou no endpoint de questões e normalizar capitalização e espaços no formulário de `apps/web/src/app/questoes/page.tsx` para evitar sugestões duplicadas.

### 3. Facilitação do uso de LaTeX no editor
* **Classificação e Justificativa:** Prioridade P1, com dificuldade técnica baixa e risco baixo em produção. O editor `apps/web/src/components/RichTextEditor.tsx` já insere fórmulas delimitadas por cifrão e `apps/web/src/components/MathPreview.tsx` já renderiza em KaTeX, permitindo adicionar barra de atalhos matemáticos rápidos sem mudar o formato TipTap JSON persistido.
* **Camadas Envolvidas:** `apps/web`, com conferência pontual em `services/exam-engine`.
* **Pontos de Atenção e Dependências:** Toda macro inserida pela nova paleta visual precisa ser suportada pelo conversor `latex_to_typst_math` em `services/exam-engine/app/pdf/richtext_to_typst.py` para evitar falhas de compilação Typst.

### 4. Inserção de alunos em massa por colagem rápida
* **Classificação e Justificativa:** Prioridade P1, com dificuldade técnica baixa e risco baixo em produção. A rota `apps/web/src/app/api/classes/[id]/students/route.ts` já suporta envio em lote via CSV, XLSX e array JSON `students` através de `upsertStudentsBulk`.
* **Camadas Envolvidas:** `apps/web`.
* **Pontos de Atenção e Dependências:** Adicionar área de colagem tabular na página `apps/web/src/app/turmas/page.tsx` para linhas copiadas de planilhas separadas por tabulação, ponto e vírgula ou vírgula, com prévia e detecção de duplicidade de `enrollmentCode` antes do envio.

### 5. Modos ultra econômico e clássicos no modo Só Gabarito
* **Classificação e Justificativa:** Prioridade P1, com dificuldade técnica baixa e risco baixo em produção. Hoje `apps/web/src/app/api/answer-sheets/generate/route.ts` fixa o preset `economic`, enquanto `@mpmv/core` e `services/exam-engine/app/pdf/typst_builder.py` já implementam os cinco modos de layout incluindo o `ultra_compact` de `0,5 cm`.
* **Camadas Envolvidas:** `apps/web`, `packages/core` e `services/exam-engine`.
* **Pontos de Atenção e Dependências:** Ao combinar margens de `0,5 cm` com 4 cartões por página em papel A5 ou A4, validar via `pytest` que a leitura óptica de QR Code e dos 4 fiduciais OMR no OpenCV continua estável.

---

## Faixa P2 — Dificuldade Técnica Baixa a Média e Risco Médio em Produção

Itens que alteram operações destrutivas, CRUD de entidades relacionadas, paginação Typst ou contratos HTTP entre Next.js e FastAPI, exigindo testes de regressão antes do merge.

### 6. Exclusão de prova
* **Classificação e Justificativa:** Prioridade P2, com dificuldade técnica baixa e risco médio em produção. Atualmente `apps/web/src/app/api/exams/[id]/route.ts` expõe somente `GET` e `PATCH`, e apagar avaliações interage com histórico de lotes impressos.
* **Camadas Envolvidas:** `apps/web` e verificação de integridade com `supabase/`.
* **Pontos de Atenção e Dependências:** Em `supabase/migrations/0001_initial_schema.sql`, `print_jobs.exam_id` utiliza `on delete set null` e a RPC `get_controlled_student_result` lê `coalesce(e.release_level, pj.release_level)`. Ao remover uma prova já aplicada, os lotes existentes passam a depender integralmente do `release_level` gravado em `print_jobs`. Requer diálogo de confirmação na interface de avaliações e limpeza consistente no fallback JSON em `apps/web/src/lib/store.ts`.

### 7. Edição de aluno, turma e PIN
* **Classificação e Justificativa:** Prioridade P2, com dificuldade técnica média e risco médio em produção. As rotas atuais contemplam criação e listagem, faltando operações `PATCH` e `DELETE` para turmas e alunos.
* **Camadas Envolvidas:** `apps/web` e `supabase/`.
* **Pontos de Atenção e Dependências:** Tratar a restrição `unique (class_id, enrollment_code)` ao editar matrículas, preferir arquivamento lógico via `archived = true` quando o aluno já tiver correções em `grading_submissions` e garantir que atualizações em `lookup_pin` reflitam imediatamente nas consultas em `/resultado`.

### 8. Separação do total de páginas por prova no PDF final
* **Classificação e Justificativa:** Prioridade P2, com dificuldade técnica média e risco médio em produção. Em `services/exam-engine/app/pdf/typst_builder.py`, a função `_page_preamble` utiliza `counter(page).display()` e `counter(page).final().first()`, exibindo a contagem acumulada do lote inteiro quando há múltiplas variações.
* **Camadas Envolvidas:** `services/exam-engine`.
* **Pontos de Atenção e Dependências:** Reiniciar a contagem por variação precisa preservar o comportamento de `#pagebreak(to: "odd")` do modo duplex e do gabarito em folha separada, usando marcação de labels via `#context` no Typst ou junção controlada com `pypdf`, mantendo `X-Page-Count` do lote e atualizando `services/exam-engine/tests/test_pdf.py`.

### 9. Visualização de múltiplas páginas no preview
* **Classificação e Justificativa:** Prioridade P2, com dificuldade técnica média e risco médio em produção. O endpoint `/v1/pdf/preview` em `services/exam-engine/app/main.py` renderiza apenas `pdf_doc[0]`, e `apps/web/src/lib/engine.ts` consome uma única string `base64Png`.
* **Camadas Envolvidas:** `services/exam-engine` e `apps/web`.
* **Pontos de Atenção e Dependências:** Manter compatibilidade do endpoint atual `/v1/pdf/preview?output=png` para não quebrar testes existentes, oferecendo saída multipágina em JSON com limite máximo de páginas rasterizadas para proteger CPU e memória durante o preview em `apps/web/src/app/avaliacoes/[id]/page.tsx`.

### 10. Proteção contra uso comercial indevido e marca d'água por hora
* **Classificação e Justificativa:** Prioridade P2, com dificuldade técnica média e risco médio em produção. Inserir marca d'água horária em Typst é direto, porém interfere na leitura óptica caso atinja fiduciais ou bolhas OMR, e travas de acesso comerciais no servidor não podem bloquear o uso particular legítimo.
* **Camadas Envolvidas:** `services/exam-engine`, `apps/web` e `packages/core`.
* **Pontos de Atenção e Dependências:** Aplicar a marca d'água em baixa opacidade e fora da área do bloco OMR gerado por `omr_geometry.py`, validando obrigatoriamente contra `services/exam-engine/tests/test_omr_e2e.py` e isolando travas de demonstração ou licença por variáveis de ambiente explícitas.

---

## Faixa P3 — Dificuldade Técnica Média e Risco Médio a Alto em Produção

Itens que alteram schema do banco, RPC de consulta de aluno ou fluxos públicos de entrada em conflito com a regra vigente de allowlist única.

### 11. Geração de PIN aleatório por prova
* **Classificação e Justificativa:** Prioridade P3, com dificuldade técnica média e risco médio a alto em produção. No schema atual em `supabase/migrations/0001_initial_schema.sql`, `lookup_pin` reside somente em `students`, sendo fixo por aluno em vez de variar por prova.
* **Camadas Envolvidas:** `supabase/`, `packages/core`, `apps/web` e opcionalmente `services/exam-engine`.
* **Pontos de Atenção e Dependências:** Requer nova migration adicionando coluna de PIN por variação em `print_variations`, geração automática na criação do lote em `apps/web/src/app/api/exams/[id]/generate/route.ts`, exibição desse código para o professor na gestão de correções e atualização coordenada da RPC `get_controlled_student_result` e de `apps/web/src/app/api/public/result/route.ts` mantendo compatibilidade com provas antigas.

### 12. Alteração da tela inicial removendo o acesso de aluno e adicionando registro de professor e recuperação de senha
* **Classificação e Justificativa:** Prioridade P3, com dificuldade técnica média e risco alto em produção. Ocultar o link de `/resultado` em `apps/web/src/app/login/page.tsx` é trivial, porém expor registro de novos professores e recuperação de senha confronta a premissa atual do `AGENTS.md` de painel fechado via allowlist única e as políticas RLS em `supabase/migrations/0002_supabase_auth_allowlist.sql`.
* **Camadas Envolvidas:** `apps/web` e `supabase/`.
* **Pontos de Atenção e Dependências:** Não ativar registro público de docentes antes da refatoração de isolamento por `owner_email` prevista na Faixa P4 para impedir que contas recém-criadas acessem ou excluam dados já existentes.

---

## Faixa P4 — Alta Dificuldade Técnica e Alto Risco Crítico em Produção

Alterações estruturais de arquitetura que convertem o sistema de monousuário privado para multiusuário ou colaborativo entre docentes.

### 13. Sistema de login completo com recuperação de senha e Entrar com o Google
* **Classificação e Justificativa:** Prioridade P4, com dificuldade técnica alta e risco crítico em produção. Envolve fluxo OAuth Google PKCE via Supabase Auth, rotas de callback no Next.js, recuperação de senha por e-mail, adaptação de autenticação no app Expo em `apps/mobile/app/(auth)/login.tsx`, verificação criptográfica completa com `crypto.subtle` no `apps/web/src/middleware.ts` e migração total de banco e repositório.
* **Camadas Envolvidas:** `supabase/`, `apps/web` e `apps/mobile`.
* **Pontos de Atenção e Dependências:** Hoje `supabase/migrations/0002_supabase_auth_allowlist.sql` usa a função global `private.is_allowed_teacher()` sem filtrar `owner_email`, e `apps/web/src/lib/store.ts` executa listagens e edições sem restrição por proprietário. Qualquer liberação de novas contas ou login Google sem reescrever todas as queries e políticas RLS por `owner_email` causará exposição cruzada de dados entre usuários.

### 14. Elaboração de prova em grupo de professores com identificador, filtro e privacidade padrão
* **Classificação e Justificativa:** Prioridade P4, com dificuldade técnica alta e risco crítico em produção. Exige modelagem relacional de grupos e identificadores de prova compartilhada, separação rígida entre visualizar uma prova em conjunto e manter ocultas por padrão as questões individuais dos colegas, filtros dedicados contra poluição no banco de questões e atualização profunda de RLS e joins.
* **Camadas Envolvidas:** `supabase/`, `packages/core`, `apps/web` e `apps/mobile`.
* **Pontos de Atenção e Dependências:** Depende integralmente da conclusão segura do item 13. Falhas em políticas RLS ou consultas podem vazar questões privadas de outros docentes ou romper a integridade de notas e lotes já corrigidos.

---

## Ordem Sugerida de Execução

1. **Onda 1 — Faixa P1:** Cabeçalho em imagem, autocompletar de matérias, paleta LaTeX compatível com `richtext_to_typst.py`, inserção em massa por colagem e seleção de presets no modo Só Gabarito com teste OMR.
2. **Onda 2 — Faixa P2:** Exclusão de prova, edição de aluno, turma e PIN, contagem de páginas por prova no PDF Typst, preview multipágina retrocompatível e marca d'água horária validada contra `test_omr_e2e.py`.
3. **Onda 3 — Faixa P3 e endurecimento prévio:** Verificação HMAC via `crypto.subtle` no `middleware.ts` e migration de PIN aleatório por variação em `print_variations`.
4. **Onda 4 — Faixa P4 e revisão de escopo:** Atualização formal do `AGENTS.md`, isolamento completo por `owner_email` nas queries de `store.ts` e nas políticas RLS do Supabase, registro de professor, recuperação de senha, Entrar com o Google, remoção do atalho de aluno na tela inicial e elaboração colaborativa de provas entre grupos de professores.

---

# Roadmap V2 — Correção 100% Offline, Motor Rust Único e Relatórios Pedagógicos

A **V2** evolui o **Minha Prova Minha Vida** para funcionar com nota instantânea mesmo em escolas sem internet, elimina o peso de memória e o *cold start* do motor Python no servidor e adiciona inteligência pedagógica sobre as correções já realizadas.

### Premissas Inegociáveis da V2
- **100% Free Tier mantido:** Vercel Free + Supabase Free + Render Free + compilação local (APK/Rust) sem custos fixos mensais.
- **Retrocompatibilidade total com a V1:** provas, cartões-resposta ("Só Gabarito") e QR Codes assinados com HMAC-SHA256 já impressos na V1 continuam sendo lidos e corrigidos normalmente.
- **Sem Python em paralelo após a V2.2:** não manteremos o motor Python como plano B permanente. Durante a V2.1 ele apenas continua atendendo a geração de PDF já existente; na V2.2 é substituído de vez por um binário único em Rust.

---

## Matriz de Classificação V2

| Onda | Foco | Dificuldade / Risco | Itens Cobertos |
| :--- | :--- | :--- | :--- |
| **V2.1** | Correção 100% Offline via WebAssembly + PWA | Média / Risco baixo em produção | Núcleo OMR em Rust puro (`packages/omr-core-rs` -> `wasm32` versionado via `pnpm run build:wasm`), PWA offline totalmente responsivo (`< 667px`) no `apps/web` (lote no PC + câmera assistida no celular via Web Worker + IndexedDB com limpeza no logout), sincronização leve (`grade-offline`) e aposentadoria do `apps/mobile` após portões de qualidade |
| **V2.2** | Motor Servidor Único em Rust | Alta / Risco médio (cutover no Render) | Microserviço `exam-engine-rs` (Axum + Typst + `omr-core-rs`), pré-aquecimento silencioso do Render, testes estruturais de PDF anti-bypass, `npm run dev:local` via Cargo nativo, benchmark de paridade e aposentadoria definitiva do motor Python |
| **V2.3** | Relatórios Pedagógicos por Questão | Baixa-média / Risco baixo em produção | Taxa de acerto por item, mapa de distratores mais marcados, comparativo entre turmas e exportação CSV/XLSX |

---

## Onda V2.1 — Correção 100% Offline via WebAssembly + PWA (Núcleo Rust Puro) — **CONCLUÍDA E VERIFICADA**

Permite que o professor corrija uma pilha inteira de provas no **computador (arrastando 30–50 fotos em lote)** ou direto no **navegador do Android/iPhone como PWA instalável**, funcionando **100% em Modo Avião** — sem depender do Render acordar, sem instalar APK e sem passar pela App Store.

> **Evidências verificadas na conclusão da Onda V2.1 (`0` grave / `0` médio no Crítico Cego Rodada 3):**
> - **Artefato WASM (`packages/omr-core-rs` -> `apps/web/public/wasm/`):** `831.43 KB` bruto / `334.73 KB` gzip; `cargo test -p omr-core-rs --release` com `6/6` fixtures reais (`100%` acurácia, média `247.7 ms`); no Chrome Web Worker `6/6` fixtures (`100%` paridade, média `409.4 ms`, `p99 = 519.5 ms`).
> - **PWA Offline & Lote PC:** `/corrigir` operando em Modo Avião real (Service Worker + Web Worker + IndexedDB limpo integralmente no logout), lote de `40` fotos no PC em `17.91 s` (`447.6 ms/foto`), `0` overflows horizontais e `0` alvos `< 44px` nas `36` checagens (`360×640`, `375×667`, `390×844`, `1280×800`), isolamento multi-professor (`404`) e rejeição de QR adulterado (`422`). `apps/mobile` e `scripts/build-apk-local.ps1` aposentados definitivamente.

### 15. Núcleo OMR compartilhado em Rust puro (`packages/omr-core-rs`)
* **Classificação e Justificativa:** Onda V2.1, dificuldade técnica média-alta e risco baixo em produção (crate nova e isolada). Substitui a dependência pesada de OpenCV por uma biblioteca leve em Rust puro (`image`, `imageproc`, `rqrr` e `hmac`/`sha2`) que compila a partir de um único código-fonte para **WebAssembly (`wasm32-unknown-unknown` via `wasm-pack`)** e para **Linux nativo (servidor V2.2)** — mantendo opcional a compilação nativa mobile (`arm64-v8a`/iOS) caso necessária no futuro.
* **Camadas Envolvidas:** `packages/omr-core-rs` (nova crate Rust no monorepo), mantendo contrato de entrada/saída compatível com `@mpmv/core`.
* **Pontos de Atenção e Dependências:** Implementar leitura de QR Code multi-passagem, detecção dos 4 quadrados fiduciais (incluindo `detect_qr_and_fiducials` para captura assistida), transformação de perspectiva (homografia), leitura adaptativa de preenchimento das bolhas (Múltipla Escolha e V/F), validação HMAC-SHA256 da chave sincronizada no login e geração do recorte auditável anotado (`<= 350 KB`). Manter banco versionado e anonimizado de fixtures em `packages/omr-core-rs/tests/fixtures/` (incluindo cartões da V1 e fotos rotacionadas, com sombra e baixa iluminação) e gerar o artefato em `apps/web/public/wasm/` localmente via `pnpm run build:wasm`.

### 16. PWA Offline + WebAssembly no `apps/web` (PC em lote + Câmera Mobile) e sincronização leve (`grade-offline`)
* **Classificação e Justificativa:** Onda V2.1, dificuldade técnica média e risco baixo em produção (aditivo sobre o fluxo atual do Next.js, sem mexer no `apps/mobile` V1). Roda o `omr-core-rs.wasm` dentro de um **Web Worker** no navegador para calcular notas localmente em milissegundos sem travar a interface e sem acordar o servidor no Render.
* **Camadas Envolvidas:** `apps/web` e `packages/core`.
* **Pontos de Atenção e Dependências:**
  * **Correção em lote no PC (`/correcoes/[jobId]`):** permitir arrastar 30–50 fotos de uma turma de uma vez (ou usar webcam), processando todas localmente no Web Worker com barra de progresso instantânea e enviando apenas o resultado leve.
  * **PWA Offline e Responsividade Total (`< 667px`) no Celular (Android + iPhone):** configurar `manifest.webmanifest`, **Service Worker** (cache do shell + arquivo `.wasm` para abrir mesmo em Modo Avião), rota mobile-first de câmera (`/corrigir`) com **captura automática quando QR + 4 fiduciais estabilizarem** (além de botão manual, lanterna e galeria), responsividade integral em todas as telas do `apps/web` pensando em viewports compactos `< 667px` (`360×640`, `375×667`, alvos `>= 44px`, barra de navegação inferior) e fila offline persistida em **IndexedDB** (armazenando provas, turmas, `qrVerificationKey` e fila de envios, com **limpeza automática integral ao fazer logout**).
  * **Persistência leve no servidor (`apps/web`):** adicionar `POST /api/jobs/[jobId]/grade-offline` para gravar a correção já calculada + recorte auditável (`<= 350 KB`) + validação de `owner_email`/assinatura e idempotência no Supabase sem acionar o Render.
  * **Aposentadoria programada do app nativo (`apps/mobile`):** manter `apps/mobile` intacto durante o desenvolvimento da V2.1 e removê-lo definitivamente (junto de `scripts/build-apk-local.ps1`) assim que o PWA offline passar em todos os testes automatizados anti-bypass (incl. rede cortada real) e no Crítico Independente Cego (`0` achados acima de `"menor"`).

---

## Onda V2.2 — Motor Servidor Único em Rust (Aposentadoria do Python) — **CONCLUÍDA E VERIFICADA**

Elimina o consumo excessivo de RAM (~300–500 MB) e a demora de *cold start* (30–60 s) do serviço Python + FastAPI + OpenCV no Render Free, unificando geração de PDF e leitura OMR em um único binário Rust leve (~10–32 MB de RAM e subida quase instantânea).

> **Evidências verificadas na conclusão da Onda V2.2 (`0` grave / `0` médio no Crítico Cego Rodada 1):**
> - **Servidor Único Rust (`services/exam-engine` — Axum + Typst 0.13 + `omr-core-rs`):** cold start local `551 ms`, RAM em repouso **`10.09 MB`** / pico **`31.88 MB`** (SLAs: `< 60 MB` / `< 180 MB`), latência média de compilação PDF (5 presets) **`7.4 ms`** (SLA `< 1.200 ms`), preview multipágina JSON **`22 ms`**.
> - **Testes Estruturais & Round-Trip (`cargo test --release`):** `7/7` aprovados em `0.81 s` (`lopdf` 5 presets + 4 papéis, `0,5 cm` + OMR protegido da marca d'água via `typst_render`, `Página 1 de 1` + verso em branco genuíno no `duplex`, Só Gabarito `1/2/4`, round-trip `PDF -> rotação 4.2° + sombra -> omr-core-rs` 100%, HTTP OMR `6/6` = `100%` acurácia em média `241.3 ms`, zero drift de vendor). Python/OpenCV/`.venv` aposentados definitivamente e `scripts/dev-local.mjs` migrado para Cargo nativo.

### 17. Microserviço `exam-engine-rs` (Axum + Typst + `omr-core-rs`)
* **Classificação e Justificativa:** Onda V2.2, dificuldade técnica alta e risco médio. Como o próprio **Typst** já é escrito em Rust, o servidor passa a usar a mesma stack nativa para compilar PDFs (5 presets, `ultra_compact` 0,5 cm, duplex, "Só Gabarito", marca d'água horária, preview multipágina) e reutiliza exatamente a mesma crate `packages/omr-core-rs` do aplicativo para qualquer upload feito pelo navegador Web.
* **Camadas Envolvidas:** `services/exam-engine` (substituição progressiva em branch/serviço de validação até cutover), `packages/omr-core-rs` e `Dockerfile`.
* **Pontos de Atenção e Dependências:** Manter 100% compatíveis os contratos HTTP atuais consumidos por `apps/web/src/lib/engine.ts` (`/health`, `/v1/pdf/compile`, `/v1/pdf/preview`, `/v1/pdf/answer-sheets`, `/v1/omr/grade`). Portar integralmente o conversor `richtext_to_typst` (incluindo fórmulas LaTeX -> Typst) e a geometria OMR (`omr_geometry`) como fonte única em Rust. Refinar a experiência no Render Free com `Dockerfile` multi-stage slim e pré-aquecimento silencioso (`GET /api/engine/warmup`) ao abrir `/avaliacoes/[id]` ou `/so-gabarito`.

### 18. Cutover no Render, testes estruturais de PDF e remoção definitiva do motor Python
* **Classificação e Justificativa:** Onda V2.2, dificuldade técnica média e risco médio de regressão visual/óptica. Garante que não existam dois motores duplicados consumindo recursos ou manutenção, sem bypasses em testes.
* **Camadas Envolvidas:** `services/exam-engine`, `package.json` (`dev:local` via Cargo nativo no Windows) e deploy no Render.
* **Pontos de Atenção e Dependências:**
  * Critério obrigatório antes da troca (portões de qualidade sem bypass): suíte estrutural em `cargo test` validando o binário PDF real e páginas rasterizadas (dimensões exatas, margens `0,5 cm` no `ultra_compact`, paginação `Página X de Y` isolada por variação, verso em branco genuíno no duplex, marca d'água fora do OMR e não-sobreposição), round-trip `PDF Rust -> OMR` com `>= 99%` de acurácia em `packages/omr-core-rs/tests/fixtures/`, paridade visual nos 5 presets + cabeçalho em imagem + "Só Gabarito" (`1`, `2` e `4` por folha) e parecer do Crítico Independente Cego sem achados acima de `"menor"`.
  * Após aprovação dos 3 portões, remover todo o código Python/OpenCV/`.venv` do repositório, atualizar `npm run dev:local` para Cargo nativo + `next dev` e realizar `git push origin main` para cutover automático no Render Free.

---

## Onda V2.3 — Relatórios Pedagógicos por Questão

Transforma os dados que já são coletados nas correções em diagnóstico pedagógico acionável para o professor, sem exigir nenhum passo extra na hora de corrigir as provas.

### 19. Análise de desempenho por questão e mapa de distratores
* **Classificação e Justificativa:** Onda V2.3, dificuldade técnica baixa-média e risco baixo em produção. Os dados de respostas por questão (`detected_answers` / gabarito oficial por variação) já existem em `grading_submissions` e `print_variations`.
* **Camadas Envolvidas:** `packages/core` (funções puras de agregação estatística), `apps/web` e leitura otimizada em `supabase/`.
* **Pontos de Atenção e Dependências:**
  * Atenção ao **embaralhamento de questões e alternativas por variação**: o agregador deve mapear cada resposta marcada de volta para a **questão original** e para a **alternativa original** usando o mapa de embaralhamento da variação, para não misturar letras embaralhadas entre provas diferentes.
  * Exibir por questão: percentual de acertos, distribuição de escolha de cada alternativa (destacando o distrator mais marcado), taxa de questões em branco/rasuradas e ranking das questões mais difíceis da prova.

### 20. Comparativo entre turmas e exportação pedagógica
* **Classificação e Justificativa:** Onda V2.3, dificuldade técnica baixa e risco baixo em produção. Reaproveita o agregador do item 19 agrupando lotes (`print_jobs`) vinculados à mesma avaliação (`exam_id`) em turmas distintas.
* **Camadas Envolvidas:** `apps/web`.
* **Pontos de Atenção e Dependências:** Disponibilizar aba/seção "Análise Pedagógica" em `/correcoes/[jobId]` e visão consolidada por prova comparando média geral, mediana, distribuição de notas por faixa e taxa de acerto por questão entre turmas, com exportação pronta em CSV/XLSX para reuniões de conselho de classe.

---

## Ordem Sugerida de Execução V2

1. **Onda V2.1 (Itens 15–16) — Offline real via WebAssembly + PWA:** criar `packages/omr-core-rs` com fixtures versionadas, suíte real sem bypass e `pnpm run build:wasm` -> integrar no `apps/web` via Web Worker (lote no PC + PWA offline com câmera assistida `/corrigir`, responsividade `< 667px`, Service Worker e IndexedDB limpo no logout) -> adicionar `POST /api/jobs/[jobId]/grade-offline` -> aprovar testes anti-bypass (incl. Modo Avião real) e Crítico Independente Cego -> aposentar e remover `apps/mobile`.
2. **Onda V2.2 (Itens 17–18) — Servidor Rust único:** implementar `exam-engine-rs` (Axum + Typst + `omr-core-rs`) mantendo contratos HTTP idênticos e pré-aquecimento silencioso no Render -> aprovar testes estruturais reais de PDF, benchmark OMR (`>= 99%`) e Crítico Independente Cego -> remover o motor Python, ajustar `dev:local` para Cargo nativo e fazer `git push origin main` para cutover automático no Render Free.
3. **Onda V2.3 (Itens 19–20) — Inteligência pedagógica:** implementar agregador des-embaralhado em `@mpmv/core` -> expor painel de acertos/distratores e comparativo entre turmas em `apps/web` com exportação CSV/XLSX -> aprovar testes e Crítico Independente Cego -> `git push origin main`.
