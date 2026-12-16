const express = require("express");
const swaggerUi = require("swagger-ui-express");

const appConfig = require("../app_config");
const { buildSpec } = require("./build_spec");

/* istanbul ignore next: executado no navegador */
// O filtro padrão da Swagger UI só procura no nome do grupo. Este procura também no caminho e
// no título da rota, sem diferenciar acentos. É enviado como texto ao navegador, portanto não
// pode usar nada de fora da própria função.
const searchPlugin = function searchPlugin() {
	return {
		fn: {
			opsFilter(taggedOps, phrase) {
				const normalize = value => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
				const search = normalize(phrase).trim();
				return taggedOps
					.map((group, tag) => {
						if (normalize(tag).includes(search)) return group;
						return group.update("operations", operations => operations.filter(item => (
							normalize(item.get("path")).includes(search)
							|| normalize(item.getIn(["operation", "summary"])).includes(search)
						)));
					})
					.filter(group => group.get("operations").size > 0);
			},
		},
	};
};

/** Router com a Swagger UI em "/" e o documento OpenAPI em "/openapi.json" */
module.exports = (apiModules) => {
	const spec = buildSpec(apiModules, {
		version: appConfig.version,
		basePath: appConfig.server.path,
	});

	const router = express.Router();
	router.get("/openapi.json", (req, res) => res.json(spec));
	router.use("/", swaggerUi.serve, swaggerUi.setup(spec, {
		customSiteTitle: spec.info.title,
		customCss: ".swagger-ui .topbar { display: none }",
		swaggerOptions: {
			docExpansion: "none", // grupos recolhidos
			filter: true,
			displayRequestDuration: true,
			defaultModelsExpandDepth: 0,
			plugins: [searchPlugin],
		},
	}));

	return router;
};
