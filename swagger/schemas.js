/**
 * Schemas das entidades, gerados a partir das colunas declaradas em models/*.model.js.
 */
const fields = require("./fields");
const { normalizeField } = require("./normalize_field");

const { CompanyModel } = require("../models/company.model");
const { ConceptionModel } = require("../models/conception.model");
const { JobModel } = require("../models/job.model");
const { GenreModel } = require("../models/genre.model");
const { PageModel } = require("../models/page.model");
const { PersonModel } = require("../models/person.model");
const { PlayModel } = require("../models/play.model");
const { PresentationModel } = require("../models/presentation.model");
const { ResourceModel } = require("../models/resource.model");
const { ResponsibleModel } = require("../models/responsible.model");
const { SettingModel } = require("../models/setting.model");
const { TheaterModel } = require("../models/theater.model");
const { UserModel } = require("../models/user.model");

const commonFields = {
	id: "Identificador",
	creationDate: "Data de criação do registro",
	updatedDate: "Data da última atualização do registro",
	visible: fields.person.visible,
	status: "Situação do cadastro do usuário",
};

const columnTypes = {
	integer: () => ({ type: "integer" }),
	boolean: () => ({ type: "integer", enum: [0, 1] }), // o MySQL devolve 0 ou 1
	varchar: () => ({ type: "string" }),
	text: () => ({ type: "string" }),
	date: () => ({ type: "string", format: "date-time" }),
	datetime: () => ({ type: "string", format: "date-time" }),
	timestamp: () => ({ type: "string", format: "date-time" }),
	enu: column => ({ type: "string", enum: column.options }),
};

/**
 * @param {Model} model
 * @param {Object} descriptions Descrição dos campos (swagger/fields.js)
 * @param {Object} options
 * @param {String[]} options.hidden Colunas que a API não devolve
 * @param {String[]} options.nullable Colunas que aceitam nulo na API, embora o modelo não declare
 * @param {Object} options.extra Campos existentes no banco que o modelo não declara
 */
function modelToSchema(model, descriptions, { hidden = [], nullable = [], extra = {} } = {}) {
	const properties = {};

	model.columns
		.filter(([name]) => !hidden.includes(name))
		.forEach(([name, column]) => {
			const property = columnTypes[column.type](column);
			const { description } = normalizeField(descriptions[name] || commonFields[name]);
			if (description) property.description = description;
			if (column.nullable || nullable.includes(name)) {
				property.nullable = true;
				if (property.enum) property.enum = [...property.enum, null];
			}
			properties[name] = property;
		});

	return { type: "object", properties: { ...properties, ...extra } };
}

const described = (entity, name, schema) => ({
	...schema,
	description: normalizeField(fields[entity][name]).description,
});

const schemas = {
	Theater: modelToSchema(TheaterModel, fields.theater),
	Person: modelToSchema(PersonModel, fields.person, { nullable: ["roleId", "nationalityId"] }),
	Play: modelToSchema(PlayModel, fields.play, {
		nullable: ["nationalityId", "genreId", "languageId", "authorId", "originalName", "referencePlay", "globalFirstDate", "spFirstDate"],
	}),
	Company: modelToSchema(CompanyModel, fields.company, { nullable: ["nationalityId"] }),
	Setting: modelToSchema(SettingModel, fields.setting, {
		extra: {
			translatorId: described("setting", "translatorId", { type: "string", nullable: true }),
			adapterId: described("setting", "adapterId", { type: "string", nullable: true }),
		},
	}),
	// o modelo declara `sessionNumber`, mas as rotas usam a coluna `sessionsNumber`
	Presentation: modelToSchema(PresentationModel, fields.presentation, {
		hidden: ["sessionNumber"],
		extra: { sessionsNumber: described("presentation", "sessionsNumber", { type: "integer" }) },
	}),
	Responsible: modelToSchema(ResponsibleModel, fields.responsible),
	Job: modelToSchema(JobModel, fields.job),
	Conception: modelToSchema(ConceptionModel, fields.conception),
	Page: modelToSchema(PageModel, fields.page),
	Resource: modelToSchema(ResourceModel, fields.resource),
	User: modelToSchema(UserModel, fields.user, { hidden: ["password", "emailConfirmationCode"] }),
	// Genre, Role, Nationality e Language têm as mesmas colunas
	ListEntry: modelToSchema(GenreModel, { name: "Nome da entrada" }),
};

schemas.Picture = {
	allOf: [
		{ $ref: "#/components/schemas/Resource" },
		{ type: "object", properties: { url: { type: "string", description: "Endereço público da imagem" } } },
	],
};

schemas.Error = {
	type: "object",
	properties: {
		error: { type: "string", description: "Código do erro" },
		errorDetails: { type: "string", description: "Detalhe do erro de validação (só em respostas 400)" },
	},
	required: ["error"],
};

module.exports = schemas;
