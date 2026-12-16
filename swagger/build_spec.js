/**
 * Gera o documento OpenAPI a partir das rotas registradas no Express.
 *
 * Fonte de cada informação:
 * - método e caminho: router do Express
 * - campos, tipos e obrigatoriedade: validateRequest() (Joi)
 * - login e permissões: authenticate()
 * - textos e resposta: describeRoute()
 */
/* eslint no-underscore-dangle: ["error", { "allow": ["_flags", "_type", "_inner", "_valids"] }] */
const joiToSwagger = require("joi-to-swagger");

const schemas = require("./schemas");
const { ref } = require("./helpers");
const { normalizeField } = require("./normalize_field");

const API_DESCRIPTION = `
API do projeto Teatro Musicado SP.

### Formato das requisições
Quase todas as rotas são \`POST\` e recebem JSON. Os campos da rota vão **dentro de \`data\`**:

\`\`\`json
{ "data": { "theaterId": 1 } }
\`\`\`

Em cada rota, a aba **Schema** mostra a descrição, o tipo e a obrigatoriedade de cada campo. O exemplo traz só os principais.

### Formato das respostas
- **Sucesso:** os campos da rota mais \`"success": true\`.
- **Erro:** \`{ "error": "CODIGO" }\`. Erros de validação (400) trazem também \`errorDetails\`.

### Como testar rotas com cadeado
1. Abra **Usuários → POST /user/login**, clique em *Try it out*, preencha e-mail e senha e execute.
2. O navegador guarda o cookie \`token\` sozinho. As demais rotas já funcionam nesta página.

Não é preciso usar o botão *Authorize*. Fora do navegador, envie o \`token\` recebido no login como cookie ou na raiz do corpo:

\`\`\`json
{ "token": "SEU_TOKEN", "data": { "name": "Theatro Municipal" } }
\`\`\`

### Limite de uso
Cada grupo de rotas aceita até 200 requisições a cada 5 minutos por IP. Acima disso, a resposta é 429.

> **Atenção:** *Execute* envia requisições reais e altera os dados deste ambiente.
`.trim();

const AUTH_DESCRIPTION = "Cookie gravado automaticamente por POST /user/login. O navegador não permite preenchê-lo por aqui: faça o login pela própria rota.";

const isRequired = joiSchema => joiSchema._flags.presence === "required";

const acceptsNull = joiSchema => joiSchema._valids.has(null);

function joiToSchema(joiSchema) {
	let schema;
	if (joiSchema._type === "alternatives") { // joi-to-swagger só considera a primeira opção
		schema = { oneOf: joiSchema._inner.matches.map(match => joiToSchema(match.schema)) };
	} else {
		schema = joiToSwagger(joiSchema).swagger;
	}
	if (schema.format === "float") delete schema.format;
	return schema;
}

/** Gera um valor de exemplo que respeita o schema */
function exampleFor(schema) {
	if (schema.oneOf) return exampleFor(schema.oneOf[0]);
	if (schema.enum) return schema.enum[0];
	if (schema.type === "number" || schema.type === "integer") return 1;
	if (schema.format === "date-time") return "1950-01-31";
	if (schema.format === "email") return "maria@exemplo.com";
	return "texto".padEnd(schema.minLength || 0, "x").slice(0, schema.maxLength);
}

/** Schema e exemplo do objeto `data` */
function buildData(requestSchema, docs) {
	const params = docs.params || {};
	const properties = {};
	const required = [];
	const example = {};

	Object.entries(requestSchema).forEach(([name, joiSchema]) => {
		const property = joiToSchema(joiSchema);
		const field = normalizeField(params[name]);

		if (field.description) property.description = field.description;
		property.example = field.example !== undefined ? field.example : exampleFor(property);
		if (isRequired(joiSchema)) required.push(name);
		// o exemplo traz só o que costuma ser necessário; os opcionais ficam no schema
		if (isRequired(joiSchema) || !acceptsNull(joiSchema)) example[name] = property.example;

		properties[name] = property;
	});

	const schema = { type: "object", properties };
	if (required.length) schema.required = required;

	return { schema, example: docs.example || example };
}

function buildRequestBody({ requestSchema, requiresAuth, docs }) {
	if (docs.upload) {
		return {
			required: true,
			content: {
				"multipart/form-data": {
					schema: {
						type: "object",
						properties: {
							file: { type: "string", format: "binary", description: "Imagem JPG ou PNG, de até 10 MB" },
						},
						required: ["file"],
					},
				},
			},
		};
	}

	const hasData = !!requestSchema && Object.keys(requestSchema).length > 0;
	if (!hasData && !requiresAuth) return undefined;

	const schema = { type: "object", properties: {} };
	// O exemplo não inclui `token`: no corpo, ele teria prioridade sobre o cookie do login
	const example = {};

	if (requiresAuth) {
		schema.properties.token = { type: "string", description: "Token de acesso. Dispensável se o cookie `token` for enviado." };
	}
	if (hasData) {
		const data = buildData(requestSchema, docs);
		schema.properties.data = data.schema;
		schema.required = ["data"];
		example.data = data.example;
	}

	return { required: hasData, content: { "application/json": { schema, example } } };
}

const errorResponse = (description, codes) => ({
	description: `${description}: ${codes.map(code => `\`${code}\``).join(", ")}`,
	content: { "application/json": { schema: ref("Error"), example: { error: codes[0] } } },
});

/** Segue as regras do error handler de routes.js */
function buildErrors({
	requestSchema, requiresAuth, authorizedRoles, docs,
}) {
	const codes = (docs.errors || []).concat(docs.upload ? ["ERR_API_UPLOAD_FILETYPE", "ERR_API_UPLOAD"] : []);
	const forbidden = codes.filter(code => code.startsWith("ERR_API") || code === "FORBIDDEN");
	const notFound = codes.filter(code => code === "ERR_NOT_FOUND");
	if (requiresAuth && authorizedRoles && !forbidden.includes("FORBIDDEN")) forbidden.push("FORBIDDEN");

	const responses = {};
	if (requestSchema) responses[400] = errorResponse("Campos inválidos", ["ERR_BAD_REQUEST"]);
	if (requiresAuth) responses[401] = errorResponse("Token ausente ou inválido", ["UNAUTHORIZED"]);
	if (forbidden.length) responses[403] = errorResponse("Operação recusada", forbidden);
	if (notFound.length) responses[404] = errorResponse("Não encontrado", notFound);
	responses[500] = errorResponse("Erro interno", ["ERR_SERVER"]);

	Object.entries(docs.statuses || {}).forEach(([status, description]) => {
		responses[status] = { description };
	});
	return responses;
}

function buildSuccess(docs) {
	if (docs.file) {
		return { description: "Arquivo", content: { [docs.file]: { schema: { type: "string", format: "binary" } } } };
	}

	const success = { success: { type: "boolean", enum: [true], description: "Confirmação de sucesso" } };
	const response = docs.response || {};
	let schema;
	if (docs.rawResponse) {
		schema = { type: "object", properties: response };
	} else if (response.$ref) {
		schema = { allOf: [response, { type: "object", properties: success }] };
	} else {
		schema = { type: "object", properties: { ...response, ...success } };
	}

	return { description: "Sucesso", content: { "application/json": { schema } } };
}

function buildDescription({ requiresAuth, authorizedRoles, docs }) {
	let access = "**Acesso:** público";
	if (requiresAuth) {
		access = authorizedRoles ? `**Acesso:** somente ${authorizedRoles.join(", ")}` : "**Acesso:** requer login";
	}
	return [access, docs.description].filter(Boolean).join("\n\n");
}

function buildPathParameters(path, docs) {
	return (path.match(/:(\w+)/g) || []).map((param) => {
		const name = param.slice(1);
		const { description, example } = normalizeField((docs.params || {})[name]);
		const isId = /id$/i.test(name);
		return {
			name,
			in: "path",
			required: true,
			description,
			schema: { type: isId ? "integer" : "string" },
			example: example !== undefined ? example : (isId && 1) || undefined,
		};
	});
}

/** Lista as rotas dos módulos, com as informações anexadas pelos middlewares */
function listRoutes(apiModules) {
	const seen = new Set();
	const found = [];

	apiModules.forEach(({ path: basePath, tag, router }) => {
		router.stack.filter(layer => layer.route).forEach(({ route }) => {
			const path = `${basePath}${route.path}`.replace(/\/{2,}/g, "/");
			// routes.all() aceita qualquer método; o uso padrão da API é POST
			const method = route.methods._all ? "post" : Object.keys(route.methods)[0]; // eslint-disable-line no-underscore-dangle
			const key = `${method} ${path}`;
			if (seen.has(key)) return; // o Express atende sempre pela primeira rota registrada
			seen.add(key);

			const handlers = route.stack.map(({ handle }) => handle);
			const auth = handlers.find(handle => handle.requiresAuth);
			const validation = handlers.find(handle => handle.requestSchema);
			const description = handlers.find(handle => handle.routeDocs);

			found.push({
				key,
				method,
				path,
				tag,
				requiresAuth: !!auth,
				authorizedRoles: auth ? auth.authorizedRoles : null,
				requestSchema: validation ? validation.requestSchema : null,
				docs: description ? description.routeDocs : {},
			});
		});
	});

	return found;
}

function buildOperation(route) {
	const {
		tag, method, path, docs, requiresAuth,
	} = route;
	const operation = {
		tags: [tag],
		summary: docs.summary,
		description: buildDescription(route),
		operationId: `${method}${path.replace(/[/:]+(\w)/g, (_, letter) => letter.toUpperCase()).replace(/\W/g, "")}`,
		responses: { 200: buildSuccess(docs), ...buildErrors(route) },
	};

	const parameters = buildPathParameters(path, docs);
	if (parameters.length) operation.parameters = parameters;
	if (method !== "get") {
		const requestBody = buildRequestBody(route);
		if (requestBody) operation.requestBody = requestBody;
	}
	if (requiresAuth) operation.security = [{ cookieAuth: [] }];

	return operation;
}

function buildSpec(apiModules, { version, basePath }) {
	const paths = {};
	listRoutes(apiModules).forEach((route) => {
		const path = route.path.replace(/:(\w+)/g, "{$1}");
		paths[path] = { ...paths[path], [route.method]: buildOperation(route) };
	});

	return {
		openapi: "3.0.3",
		info: { title: "API Teatro Musicado SP", version, description: API_DESCRIPTION },
		servers: [{ url: basePath, description: "Este servidor" }],
		tags: apiModules.map(({ tag, description }) => ({ name: tag, description })),
		paths,
		components: {
			schemas,
			securitySchemes: {
				cookieAuth: {
					type: "apiKey", in: "cookie", name: "token", description: AUTH_DESCRIPTION,
				},
			},
		},
	};
}

module.exports = { buildSpec, listRoutes };
