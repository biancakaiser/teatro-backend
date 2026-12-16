/**
 * Descreve uma rota para a documentação (Swagger). Não altera a requisição.
 *
 * Os campos, tipos e permissões NÃO são informados aqui: o gerador (swagger/build_spec.js)
 * os lê de validateRequest() e authenticate(). Aqui ficam só os textos e a resposta.
 *
 * @param {Object} docs
 * @param {String} docs.summary Título curto da rota
 * @param {String} [docs.description] Detalhes e avisos (aceita Markdown)
 * @param {Object} [docs.params] Descrição de cada campo de `data` e de cada parâmetro da URL.
 *   Valor: texto ou { description, example }
 * @param {Object} [docs.example] Exemplo de `data`, quando o exemplo automático não serve
 * @param {Object} [docs.response] Campos da resposta (ver swagger/helpers.js), ou ref("Entidade")
 *   quando os campos da entidade vêm direto na raiz da resposta
 * @param {Boolean} [docs.rawResponse] A resposta não inclui o campo `success`
 * @param {String[]} [docs.errors] Códigos de erro específicos da rota
 * @param {Object} [docs.statuses] Respostas HTTP fora do padrão: { 409: "descrição" }
 * @param {Boolean} [docs.upload] A rota recebe uma imagem em multipart/form-data
 * @param {String} [docs.file] A rota responde com um arquivo deste tipo (ex.: "image/jpeg")
 */
module.exports = (docs) => {
	const middleware = (req, res, next) => next();
	middleware.routeDocs = docs;
	return middleware;
};
