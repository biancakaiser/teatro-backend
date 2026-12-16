const routes = require("express").Router();
const bodyParser = require("body-parser");
const cookieParser = require("cookie-parser");
const appConfig = require("./app_config");

routes.use(bodyParser.json());// enables parsing json
routes.use(cookieParser());// parses the cookies

// CORS handling middleware
routes.use((request, response, next) => {
	const origin = request.get("origin");
	const method = request.method.toLowerCase();

	if (method === "get") { // allow all get requests
		next();
	} else if (appConfig.server.checkOrigin(origin)) { // verify request origin before continuing
		response.header("Access-Control-Allow-Origin", origin);
		response.header("Access-Control-Allow-Credentials", "true");

		if (method === "options") { // if CORS preflight request, respond with allowed methods, headers and max-age
			response.header("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
			response.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept");
			response.header("Access-Control-Max-Age", "86400"); // preflight response valid for a day
		}

		next();
	} else {
		response.status(403).end(); // invalid origin
	}
});

// Send formatted response middleware
routes.use((request, response, next) => {
	response.sendResult = (data = {}) => {
		const responseData = data;
		responseData.success = true;
		return response.send(responseData);
	};


	request.getIPAddress = () => (
		request.headers["x-forwarded-for"]
		|| request.connection.remoteAddress
		|| request.socket.remoteAddress
		|| request.connection.socket.remoteAddress
	);

	request.getUserAgent = () => request.headers["user-agent"];

	next();
});

/* eslint-disable global-require, object-curly-newline */
// API routes (a mesma lista monta as rotas e gera a documentação)
const apiModules = [
	{ path: "/", tag: "Status", description: "Funcionamento do servidor", router: require("./api/status.api") },
	{ path: "/page", tag: "Páginas", description: "Páginas de conteúdo do site", router: require("./api/page.api") },
	{ path: "/user", tag: "Usuários", description: "Cadastro, login e administração de usuários", router: require("./api/user.api") },
	{ path: "/theater", tag: "Teatros", description: "Teatros, responsáveis e fotos", router: require("./api/theater.api") },
	{ path: "/person", tag: "Pessoas", description: "Pessoas, trabalhos e fotos", router: require("./api/person.api") },
	{ path: "/resource", tag: "Arquivos", description: "Envio e consulta de imagens", router: require("./api/resource.api") },
	{ path: "/play", tag: "Peças", description: "Peças, concepções e fotos", router: require("./api/play.api") },
	{ path: "/company", tag: "Companhias", description: "Companhias e fotos", router: require("./api/company.api") },
	{ path: "/setting", tag: "Montagens", description: "Montagens de peças e suas apresentações", router: require("./api/setting.api") },
	{ path: "/lists", tag: "Listas", description: "Listas auxiliares (gêneros, funções, nacionalidades, idiomas) e patrocinadores", router: require("./api/lists.api") },
	{ path: "/search", tag: "Busca", description: "Buscas públicas do site", router: require("./api/search.api") },
	{ path: "/statistics", tag: "Estatísticas", description: "Totais cadastrados", router: require("./api/statistics.api") },
];
/* eslint-enable object-curly-newline */

apiModules.forEach(({ path, router }) => routes.use(path, router));

// API documentation (Swagger UI)
if (appConfig.docs.enabled) {
	routes.use("/docs", require("./swagger")(apiModules));
}
/* eslint-enable global-require */

// Error handler
routes.use((error, req, res, next) => {
	console.error("[Error]:", req.originalUrl, error);
	if (error.message.startsWith("ERR_API")) {
		res.status(403).send({ error: error.message });
	} else if (error.code === "ERR_DUP_ENTRY") {
		res.status(409).send({ error: "ERR_API_DUPLICATE" });
	} else if (error.name === "ValidationError") {
		res.status(400).send({
			errorDetails: error.details[0].message,
			error: "ERR_BAD_REQUEST",
		});
	} else if (error.status === 404 || error.message === "ERR_NOT_FOUND") {
		res.status(404).send({ error: "ERR_NOT_FOUND" });
	} else if (error.status === 403 || error.message === "FORBIDDEN") {
		res.status(403).send({ error: "FORBIDDEN" });
	} else if (error.status === 401 || error.message === "UNAUTHORIZED") {
		res.status(401).send({ error: "UNAUTHORIZED" });
	} else {
		res.status(500).send({ error: "ERR_SERVER" });
		console.error(error);
	}
});

module.exports = routes;
module.exports.apiModules = apiModules;
