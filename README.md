# Menu API

API em Express e TypeScript para criar, listar e excluir menus hierárquicos no MongoDB. O código segue a estrutura do desafio, com rotas, controllers, validação e modelos.

## Rodar e testar

Com Docker e Compose instalados, rode na raiz do projeto.

```sh
./make-docker
curl -fsS http://localhost:8000/health/ready
./make-docker test
```

A primeira execução sobe uma instância da API e o MongoDB. Os testes rodam em um ambiente separado e cobrem o comportamento da API, a persistência e o fluxo completo pelo HTTP.

Use `./make-docker docs` para testar as rotas pelo Swagger em [localhost:8080](http://localhost:8080). `./make-docker down` encerra os serviços do projeto, inclusive contêineres de serviços antigos, e mantém os dados do MongoDB. Para trocar as portas publicadas, use `API_PORT` e `SWAGGER_PORT`.

## Rotas

| Método e caminho | O que faz |
| --- | --- |
| `POST /api/v1/menu` | Cria um item e retorna `201` com seu ID. |
| `GET /api/v1/menu` | Retorna as raízes com seus descendentes. |
| `DELETE /api/v1/menu/:id` | Exclui um item e todos os seus descendentes. |
| `GET /health/live` | Verifica se o processo HTTP responde. |
| `GET /health/ready` | Verifica a conexão com o MongoDB. |

```sh
curl -fsS -X POST http://localhost:8000/api/v1/menu \
  -H 'Content-Type: application/json' -d '{"name":"Informática"}'

curl -fsSi 'http://localhost:8000/api/v1/menu?limit=10'
```

Para criar um submenu, envie também `relatedId` com o ID do pai. O nome é único e aceita até 120 caracteres após remover espaços das extremidades.

Na lista, `limit` aceita de 1 a 100 raízes e `cursor` retoma a leitura depois da última raiz da página anterior. A API informa a próxima página no cabeçalho `Link`. Se o resultado passar de 10.000 itens, contando os descendentes, a API retorna `409 MENU_RESULT_TOO_LARGE`. Os exemplos e demais respostas estão no [OpenAPI](docs/openapi.yaml).

O limite de profundidade é configurável por `MAX_MENU_DEPTH` no `.env`. O padrão é 256 e são aceitos inteiros de 1 a 1.024, contando a raiz como nível 1. Após alterar o valor, reinicie a API ou rode `./make-docker` para aplicar no Docker. Criar um submenu além do limite ou listar uma árvore antiga que já o ultrapasse retorna `409 MENU_DEPTH_LIMIT_EXCEEDED`. A rota `DELETE` permite excluir esses ramos.

## Implementação

Cada item registra os ancestrais para localizar uma subárvore de uma vez. Na criação de um submenu, a transação também atualiza o pai. Assim, se uma exclusão concorrente atingir esse pai, as operações entram em conflito e o driver reavalia a transação.

Na paginação, a API consulta as raízes pelo cursor e depois busca seus descendentes por `ancestors`. Alterações feitas entre as duas consultas podem aparecer na mesma resposta.

Um `Map` agrupa os itens por pai, e o Express serializa a árvore de objetos. A montagem é linear no número de itens. O máximo configurável de 1.024 níveis deixa margem para a pilha do serializador, e o teto de 10.000 itens limita o volume carregado em uma resposta.

O `express-rate-limit` usa seu contador padrão em memória para as rotas de menu. O padrão é de 120 requisições por IP em uma janela de 60 segundos, ajustável por `RATE_LIMIT_MAX` e `RATE_LIMIT_WINDOW_MS`. Ao exceder a cota, a API responde com `429` e `Retry-After`. Os contadores são renovados ao fim da janela e zerados ao reiniciar o processo. Atrás de um proxy, configure `TRUST_PROXY` com os endereços ou redes confiáveis.

O HTTP dá até 10 s para receber os cabeçalhos e 15 s para receber a requisição, com JSON de até 16 KiB. No MongoDB, os prazos de 2 s para seleção de servidor e para espera no pool limitam o tempo de espera por conexão. O socket tem 10 s de inatividade e a prontidão dá 1 s ao `ping`. O encerramento tem 9 s para drenar requisições e fechar conexões, dentro dos 10 s padrão do Compose.

## Verificações extras

- `./make-docker load` roda o k6 contra uma instância isolada, com 500 usuários virtuais por padrão e uma cota de requisições maior para o teste. Para o cenário de estresse, use `VUS=2000 ./make-docker load`.
- `npm ci` e `npm run check` executam a checagem local com Node.js 22.13 ou superior. O comando inclui ESLint, `npm audit`, compilação e testes unitários.

O Datadog é opcional. Para ativá-lo, preencha `DD_API_KEY` no `.env` seguindo o [arquivo de exemplo](.env.example), ajuste `DD_SITE` para sua conta e habilite `COMPOSE_PROFILES=datadog` e `DD_AGENT_HOST=datadog`. O `hot-shots` envia `menu_api.http.requests` e `menu_api.http.duration_ms` por UDP ao Agent, com tags de ambiente, serviço, método, rota e status. A entrega das métricas é de melhor esforço.

Para rodar a API fora do Docker, use MongoDB 8.0 com replica set, configure `MONGO_URL` no `.env` e execute `npm ci` e `npm run dev`.
