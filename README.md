# urbs. — Plataforma Colaborativa de Monitoramento Urbano

![PHP](https://img.shields.io/badge/PHP-8.2.12-777BB4?style=flat-square&logo=php&logoColor=white)
![MariaDB](https://img.shields.io/badge/MariaDB-10.4.32-003545?style=flat-square&logo=mariadb&logoColor=white)
![Leaflet](https://img.shields.io/badge/Leaflet-1.9.4-199900?style=flat-square&logo=leaflet&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-0.158.0-000000?style=flat-square&logo=threedotjs&logoColor=white)
![Status](https://img.shields.io/badge/Status-TCC%20Conclu%C3%ADdo-c7f36b?style=flat-square)

Plataforma web full-stack de inteligência espacial colaborativa desenvolvida para **Montes Claros — MG**. O **URBS** conecta cidadãos, empresas solucionadoras credenciadas por CNPJ/MEI e a administração territorial em um fluxo transparente de registro georreferenciado, triagem técnica e acompanhamento em linha do tempo de ocorrências de infraestrutura urbana.

> **Trabalho de Conclusão de Curso (TCC)** · Técnico em Desenvolvimento de Sistemas (Turma `251BTTDS`)  
> **Instituição:** Proz Educação — Montes Claros, MG · **Orientador:** Prof. Luciano Rocha · **Ano:** 2026

---

## Visão Geral dos Módulos

* **Portal Institucional (`index.html`):** apresentação editorial do projeto, manifesto, comparativo visual de transformações urbanas e acesso rápido às categorias e ao mapa.
* **Acesso Orbital 3D (`login.html`):** autenticação e cadastro com globo terrestre interativo em WebGL (Three.js + shaders GLSL) focado em Montes Claros e sequência de aproximação óptica até a malha viária do mapa.
* **Mapa Colaborativo ao Vivo (`mapa.html`):** visualização espacial em camadas **Tático** e **Satélite**, filtros combinados por status, categoria e busca textual, índice territorial sincronizado com o banco e gaveta de dossiê com linha do tempo de cada protocolo (`#URB-0001`).
* **Estúdio de Registro Territorial (`registro.html`):** seleção de coordenadas por clique, arraste, busca de logradouro ou GPS, validação dentro do perímetro de Montes Claros, alerta de duplicidade por proximidade e anexo de evidência fotográfica (`JPG`, `PNG` ou `WebP`).
* **Central Operacional (`painel.html`):** interface adaptada por nível de acesso (**RBAC**):
  * **Cidadão (`citizen`):** acompanhamento dos próprios protocolos e fluxo de solicitação de credenciamento empresarial com pré-visualização de crachá 3D e validação algorítmica de CNPJ.
  * **Empresa Solucionadora (`resolver`):** fila filtrada pela categoria vinculada, indicadores setoriais, despacho técnico com atualização de status/parecer e exportação em CSV.
  * **Administrador Master (`master`):** visão global de Montes Claros, painel analítico de eficiência, despacho geral, exportação em CSV e mesa de curadoria para aprovação ou recusa fundamentada de empresas parceiras.

---

## Documentação Técnica (PDF)

* 📄 **[Acessar Documentação Técnica Final do TCC (PDF)](urbs/docs/Documentação%20Técnica%20Final%20do%20TCC%20—%20URBS.pdf)**

---

## Capturas do Sistema

| Portal Institucional | Acesso Orbital 3D |
| :---: | :---: |
| ![Portal Institucional URBS](urbs/docs/screenshots/home.jpg.png) | ![Acesso Orbital 3D URBS](urbs/docs/screenshots/login-orbital.jpg.png) |

| Mapa Colaborativo ao Vivo | Estúdio de Registro Territorial |
| :---: | :---: |
| ![Mapa Colaborativo ao Vivo](urbs/docs/screenshots/mapa-ao-vivo.jpg.png) | ![Estúdio de Registro Territorial](urbs/docs/screenshots/registro-territorial.jpg.png) |

### Central Operacional & Inteligência Territorial (Admin Master)

![Central Operacional Master](urbs/docs/screenshots/central-master.png.png)

---

## Tecnologias Utilizadas

| Camada | Tecnologia | Versão | Finalidade |
| :--- | :--- | :--- | :--- |
| **Back-end** | PHP (PDO + REST JSON) | `8.2.12` | API REST, sessões HTTP, controle de acesso RBAC e upload de imagens |
| **Banco de Dados** | MariaDB (InnoDB / UTF-8) | `10.4.32` | Persistência relacional com chaves estrangeiras e índice espacial |
| **Administração BD** | phpMyAdmin | `5.2.1` | Importação do esquema SQL e inspeção dos dados em ambiente XAMPP |
| **Front-end** | HTML5, CSS3, JavaScript ES6+ | Nativo | Interfaces responsivas, tema escuro/claro e consumo assíncrono via `fetch` |
| **Cartografia** | Leaflet + OpenStreetMap / Esri | `1.9.4` | Mapa interativo, geocodificação e camadas Tático e Satélite |
| **Gráficos 3D & Motion** | Three.js + GSAP | `0.158.0` / `3.12.5` | Globo 3D interativo em WebGL e coreografias de transição |

---

## Estrutura do Projeto

```text
TCC-Project/
├── README.md
└── urbs/
    ├── backend/
    │   ├── config/
    │   │   └── database.php          # Conexão PDO com MariaDB
    │   ├── public/
    │   │   ├── index.php             # Ponto de entrada da API
    │   │   └── api/
    │   │       ├── auth/             # login, register, logout, session
    │   │       ├── categories/       # list
    │   │       ├── occurrences/      # list, create, update, delete, update_status, history, stats
    │   │       └── partners/         # request, my_status, manage
    │   └── src/
    │       └── middlewares/
    │           └── auth.php          # Sessão, verificação de papéis (RBAC) e respostas JSON
    ├── database/
    │   ├── urbs.sql                  # Script completo de criação do banco e seed inicial
    │   └── migrations/
    │       └── 001_integracao_frontend.sql
    └── public/
        ├── index.html                # Página inicial
        ├── login.html                # Portal de acesso orbital 3D
        ├── mapa.html                 # Mapa colaborativo ao vivo
        ├── registro.html             # Estúdio de registro de ocorrências
        ├── painel.html               # Central operacional (Cidadão / Empresa / Master)
        ├── assets/                   # CSS, JS, texturas 3D, imagens e mídia
        └── uploads/occurrences/      # Fotos enviadas pelos usuários
```

---

## Modelo de Dados (`urbs.sql`)

O banco relacional `urbs` (`utf8mb4_unicode_ci`) é composto por **5 tabelas**:

* **`categories`:** catálogo das 7 categorias urbanas pré-carregadas (*Pavimentação*, *Iluminação pública*, *Acessibilidade*, *Descarte irregular de resíduos*, *Drenagem*, *Sinalização* e *Outro*).
* **`users`:** usuários autenticados com hash seguro de senha, perfil (`citizen`, `resolver`, `master`) e vínculo opcional de empresa (`category_id`, `company_name`, `cnpj`).
* **`occurrences`:** registros georreferenciados (`latitude` e `longitude` em `DECIMAL(10,7)`), status do ciclo de vida (`pending`, `in_analysis`, `in_progress`, `resolved`, `rejected`), evidência fotográfica (`photo_url`) e índice composto `idx_occurrences_location`.
* **`occurrence_history`:** trilha imutável de auditoria registrando status anterior, novo status, parecer técnico, autor da mudança e carimbo de data/hora.
* **`partner_requests`:** solicitações de credenciamento de empresas via CNPJ/MEI com status (`pending`, `approved`, `rejected`), parecer do administrador (`review_note`) e data da curadoria (`reviewed_at`).

---

## Catálogo da API REST

Base local padrão: `http://localhost/urbs/backend/public/api/`

| Recurso | Método | Endpoint | Acesso | Descrição |
| :--- | :---: | :--- | :--- | :--- |
| **Autenticação** | `POST` | `auth/register.php` | Público | Cria nova conta com perfil `citizen` e senha criptografada |
| **Autenticação** | `POST` | `auth/login.php` | Público | Valida credenciais e inicia sessão PHP autenticada |
| **Autenticação** | `GET` | `auth/session.php` | Público | Retorna estado da sessão e dados do usuário autenticado |
| **Autenticação** | `POST` | `auth/logout.php` | Autenticado | Encerra a sessão ativa no servidor |
| **Categorias** | `GET` | `categories/list.php` | Público | Lista categorias urbanas ativas |
| **Ocorrências** | `GET` | `occurrences/list.php` | Público / Filtrado | Lista ocorrências (`?my_occurrences=1`, `?my_company=1`, filtros) |
| **Ocorrências** | `POST` | `occurrences/create.php` | Autenticado | Registra nova ocorrência georreferenciada com upload opcional de foto |
| **Ocorrências** | `POST` | `occurrences/update.php` | Autor / Master | Edita ocorrência ainda em estado pendente |
| **Ocorrências** | `POST` | `occurrences/delete.php` | Autor / Master | Remove ocorrência conforme regras de permissão |
| **Ocorrências** | `POST` | `occurrences/update_status.php` | Resolver / Master | Atualiza status e grava parecer na `occurrence_history` |
| **Ocorrências** | `GET` | `occurrences/history.php` | Autenticado | Retorna linha do tempo completa de uma ocorrência |
| **Ocorrências** | `GET` | `occurrences/stats.php` | Resolver / Master | Retorna KPIs consolidados e demanda por categoria |
| **Parcerias** | `POST` | `partners/request.php` | Citizen | Protocola solicitação de credenciamento por CNPJ/MEI |
| **Parcerias** | `GET` | `partners/my_status.php` | Autenticado | Consulta o status e o parecer da solicitação do usuário |
| **Parcerias** | `GET` / `POST` | `partners/manage.php` | Master | Lista pedidos e aprova (promovendo a `resolver`) ou recusa com motivo |

---

## Segurança Implementada

* **Senhas criptografadas:** armazenamento com `password_hash()` e verificação via `password_verify()`.
* **Proteção contra SQL Injection:** todas as consultas usam *Prepared Statements* em PDO.
* **Controle de Acesso Baseado em Papéis (RBAC):** middleware centralizado (`backend/src/middlewares/auth.php`) valida sessão e permissões por perfil em cada endpoint protegido.
* **Validação de entrada e upload:** sanitização de campos, validação algorítmica de CNPJ, conferência de perímetro geográfico e restrição de tipo MIME/tamanho nas fotos enviadas.
* **Prevenção de XSS:** escape explícito de conteúdo dinâmico renderizado nas interfaces.

---

## Instalação e Execução Local (XAMPP)

### Pré-requisitos
* **XAMPP** com **Apache**, **PHP 8.2+** e **MariaDB 10.4+** (ou MySQL 8.0+).
* Navegador moderno com suporte a WebGL e ES Modules.

### Passo a passo

1. **Clone o repositório** e copie a pasta `urbs/` para o diretório `htdocs` do XAMPP:
   ```bash
   git clone [https://github.com/Davi161108/TCC-Project.git](https://github.com/Davi161108/TCC-Project.git)
   ```
   Caminho esperado no servidor local: `C:\xampp\htdocs\urbs\`

2. **Inicie os serviços:** abra o **XAMPP Control Panel** e inicie **Apache** e **MySQL**.

3. **Crie e importe o banco de dados:**
   * Acesse `http://localhost/phpmyadmin`.
   * Clique na aba **Importar**, selecione `urbs/database/urbs.sql` e execute.
   * O script cria automaticamente o banco `urbs`, as 5 tabelas, os índices e as 7 categorias urbanas.

4. **Verifique a conexão com o banco:**
   * Confira `urbs/backend/config/database.php` (padrão local do XAMPP: host `127.0.0.1`, banco `urbs`, usuário `root`, senha vazia `""`).

5. **Execute a aplicação:**
   * Abra `http://localhost/urbs/public/index.html` no navegador.
   * Crie uma conta em `login.html` para testar o fluxo completo de registro no mapa e acompanhamento no painel.
   * *(Opcional para testar o perfil Master)*: no phpMyAdmin, atualize a coluna `role` do seu usuário na tabela `users` para `master`.

---

## Equipe

Projeto desenvolvido de forma colaborativa por:

* **Davi Aguiar**
* **Saulo Guimarães**

**Curso:** Técnico em Desenvolvimento de Sistemas — Turma `251BTTDS`  
**Instituição:** Proz Educação · Montes Claros, MG · 2026
