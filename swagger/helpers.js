/** Atalhos para descrever respostas em describeRoute(). */

/** Referência a uma entidade definida em swagger/schemas.js */
const ref = name => ({ $ref: `#/components/schemas/${name}` });

const text = (description, extra = {}) => ({ type: "string", description, ...extra });

const number = (description, extra = {}) => ({ type: "number", description, ...extra });

const bool = (description, extra = {}) => ({ type: "boolean", description, ...extra });

const object = (properties, description) => ({ type: "object", description, properties });

const arrayOf = (items, description) => ({ type: "array", description, items });

/** Entidade acrescida de campos que só existem em determinada resposta */
const extend = (name, properties) => ({ allOf: [ref(name), object(properties)] });

module.exports = {
	ref,
	text,
	number,
	bool,
	object,
	arrayOf,
	extend,
};
