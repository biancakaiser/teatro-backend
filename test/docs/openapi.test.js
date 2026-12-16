/**
 * Garante que a documentação acompanha o código. Não usa o banco de dados.
 * Execução: npm run test:docs
 */
const { expect } = require("chai");
const Joi = require("joi");
const SwaggerParser = require("@apidevtools/swagger-parser");

const { apiModules } = require("../../routes");
const { buildSpec, listRoutes } = require("../../swagger/build_spec");

const spec = buildSpec(apiModules, { version: "1.0.0", basePath: "/v1" });
const routes = listRoutes(apiModules);

const bodyOf = ({ method, path }) => {
	const operation = spec.paths[path.replace(/:(\w+)/g, "{$1}")][method];
	return operation.requestBody && operation.requestBody.content["application/json"];
};

describe("Documentação da API", () => {
	it("gera um documento OpenAPI válido", async () => {
		await SwaggerParser.validate(JSON.parse(JSON.stringify(spec)));
	});

	it("inclui todas as rotas registradas", () => {
		apiModules.forEach(({ path, router }) => {
			const hidden = router.stack.filter(layer => !layer.route && !layer.regexp.fast_slash);
			expect(hidden.length, `${path}: use routes.post/get/all em vez de routes.use para criar rotas`).to.equal(0);
		});
		const operations = Object.values(spec.paths).reduce((total, path) => total + Object.keys(path).length, 0);
		expect(operations).to.equal(routes.length);
	});

	routes.forEach((route) => {
		it(`descreve ${route.key}`, () => {
			const { docs, requestSchema, path } = route;
			expect(docs.summary, "falta describeRoute({ summary })").to.be.a("string");

			const urlParams = (path.match(/:(\w+)/g) || []).map(param => param.slice(1));
			const accepted = Object.keys(requestSchema || {}).concat(urlParams);
			expect(Object.keys(docs.params || {}), "params deve descrever exatamente os campos da rota").to.have.members(accepted);

			if (requestSchema && Object.keys(requestSchema).length) {
				const { error } = Joi.validate(bodyOf(route).example.data, requestSchema);
				expect(error, "o exemplo não passa na validação da própria rota").to.equal(null);
			}
		});
	});
});
