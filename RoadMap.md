# Roadmap Priorizado — Minha Prova Minha Vida

> **Status Atual (2026-12-03):** **Ondas 1 a 4 (todos os 14 itens P1–P4) concluídas e verificadas** na branch `main` (`069cd51`, `1ee1e28`, `cc7789b`, `53f0343`), com verificação caixa-preta E2E, benchmarks dentro dos SLAs e parecer do crítico independente cego com `0 achados acima de "menor"`.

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
