const routes = require("express").Router();

const Joi = require("joi");
const RateLimit = require("express-rate-limit");
const Setting = require("../_model/setting.model.js");
const Presentation = require("../_model/presentation.model.js");
const Theater = require("../_model/theater.model.js");
const Play = require("../_model/play.model.js");
const Company = require("../_model/company.model.js");
const Person = require("../_model/person.model.js");
const Genre = require("../_model/genre.model.js");

const {
	wrapAsync, authenticate, validateRequest, describeRoute,
} = require("./middleware");
const fields = require("../swagger/fields");
const {
	ref, text, arrayOf, extend,
} = require("../swagger/helpers");
const { JoiEntityId, JoiMultipleEntityIds } = require("../core/utils/general");
const { SettingBaseRepo } = require("../repositories/repositories");

routes.use(new RateLimit({
	windowMs: 5 * 60 * 1000, // 5 minute window
	max: 200, // requests per windowMs
	delayAfter: 100,
	delayMs: 1000,
}));

module.exports = routes;


// Dados devolvidos por Setting.getInfo(), usados na documentação
const settingInfo = extend("Setting", {
	genre: text("Nome do gênero"),
	language: text("Nome do idioma"),
	company: ref("Company"),
	presentations: arrayOf(extend("Presentation", { theater: ref("Theater") })),
});

const { genreId, ...updatableFields } = fields.setting;

routes.post("/create", describeRoute({
	summary: "Cria uma montagem",
	params: fields.setting,
	response: { setting: settingInfo },
}), authenticate(), validateRequest({
	playId: JoiEntityId,
	companyId: JoiEntityId,
	genreId: JoiEntityId.allow(null),
	year: Joi.string().length(4).allow(""),
	languageId: JoiEntityId.allow(null),
	kind: Joi.string().allow("", null),
	translatorId: JoiMultipleEntityIds,
	adapterId: JoiMultipleEntityIds,
}), wrapAsync(async (req, res) => {
	const { payload } = res.locals;
	const setting = new Setting();

	const play = await Play.getById(payload.playId);
	const company = await Company.getById(payload.companyId);

	setting.setPlay(play);
	setting.setCompany(company);

	if (payload.genreId) {
		const genre = await Genre.getById(payload.genreId);
		setting.setGenre(genre);
	}

	if (payload.languageId) {
		setting.languageId = payload.languageId;
	}

	if (payload.year) {
		setting.year = payload.year;
	}

	if (payload.kind) {
		setting.kind = payload.kind.toUpperCase();
		setting.kind.replace(" ", "_");
	}

	if (payload.translatorId) {
		// const translator = await Person.getById(payload.translatorId);
		setting.setTranslator(payload.translatorId);
	}

	if (payload.adapterId) {
		// const adapter = await Person.getById(payload.adapterId);
		setting.setAdapter(payload.adapterId);
	}

	await setting.save();

	res.sendResult({ setting: await setting.getInfo() });
}));

routes.post("/update", describeRoute({
	summary: "Altera uma montagem",
	description: "Campos vazios ou nulos são ignorados. O gênero não pode ser alterado por esta rota.",
	params: { id: { description: "ID da montagem (enviado como texto)", example: "1" }, ...updatableFields },
	response: { setting: settingInfo },
}), authenticate(), validateRequest({
	id: Joi.string().required(),
	playId: JoiEntityId.allow("", null),
	companyId: JoiEntityId.allow("", null),
	// genreId: JoiEntityId.allow(null),
	year: Joi.string().length(4).allow("", null),
	languageId: JoiEntityId.allow("", null),
	kind: Joi.string().allow("", null),
	translatorId: JoiMultipleEntityIds,
	adapterId: JoiMultipleEntityIds,
}), wrapAsync(async (req, res) => {
	const { payload } = res.locals;
	const setting = await Setting.getById(payload.id);

	if (payload.playId) {
		const play = await Play.getById(payload.playId);
		setting.setPlay(play);
	}

	if (payload.companyId) {
		const company = await Company.getById(payload.companyId);
		setting.setCompany(company);
	}

	if (payload.languageId) {
		setting.languageId = payload.languageId;
	}

	if (payload.year) {
		setting.year = payload.year;
	}

	if (payload.kind) {
		setting.kind = payload.kind.toUpperCase();
		setting.kind.replace(" ", "_");
	}

	if (payload.translatorId) {
		setting.translatorId = payload.translatorId === " " ? null : payload.translatorId;
	}

	if (payload.adapterId) {
		setting.adapterId = payload.adapterId === " " ? null : payload.adapterId;
	}

	await setting.save();

	res.sendResult({ setting: await setting.getInfo() });
}));

routes.post("/addPresentation", describeRoute({
	summary: "Adiciona uma apresentação à montagem",
	params: fields.presentation,
	response: { presentation: ref("Presentation") },
}), authenticate(), validateRequest({
	settingId: JoiEntityId.required(),
	theaterId: JoiEntityId.required(),
	date: Joi.date().required(),
	sessionsNumber: Joi.number().required(),
}), wrapAsync(async (req, res) => {
	const { payload } = res.locals;

	const setting = await Setting.getById(payload.settingId);
	const theater = await Theater.getById(payload.theaterId);

	const presentation = await setting.addPresentation(payload.date, theater, payload.sessionsNumber);

	res.sendResult({ presentation: await presentation.getInfo() });
}));

routes.post("/removePresentation", describeRoute({
	summary: "Remove uma apresentação da montagem",
	params: { presentationId: "ID da apresentação" },
}), authenticate(), validateRequest({
	presentationId: JoiEntityId.required(),

}), wrapAsync(async (req, res) => {
	const { payload } = res.locals;
	const presentation = await Presentation.getById(payload.presentationId);
	await presentation.remove();

	res.sendResult();
}));


routes.post("/getRecord", describeRoute({
	summary: "Consulta a ficha completa de uma montagem",
	description: "Inclui a companhia e as apresentações, com seus teatros.",
	params: { settingId: "ID da montagem" },
	response: { setting: settingInfo },
	errors: ["ERR_API_SETTING_NOT_FOUND"],
}), validateRequest({
	settingId: JoiEntityId.required(),
}), wrapAsync(async (req, res) => {
	const { payload } = res.locals;

	const foundSetting = await Setting.findById(payload.settingId);
	if (!foundSetting) throw Error("ERR_API_SETTING_NOT_FOUND");

	res.sendResult({ setting: await foundSetting.getInfo() });
}));

routes.post("/getAll", describeRoute({
	summary: "Lista as montagens",
	response: { settings: arrayOf(ref("Setting")) },
}), validateRequest({
}), wrapAsync(async (req, res) => {
	const settings = await SettingBaseRepo.find();
	res.sendResult({ settings: settings.map(setting => setting.sanitized()) });
}));

// NOTE: nunca é executada, porque a rota acima com o mesmo caminho responde antes.
// Por isso não aparece na documentação.
routes.post("/removePresentation", authenticate(), validateRequest({
	settingId: JoiEntityId.required(),
	presentationId: JoiEntityId.required(),
}), wrapAsync(async (req, res) => {
	const { payload } = res.locals;
	const setting = await Setting.getById(payload.settingId);
	const presentation = await Presentation.getById(payload.presentationId);
	await setting.removePresentation(presentation);

	res.sendResult({ setting: await setting.getInfo() });
}));

routes.post("/delete", describeRoute({
	summary: "Exclui uma montagem",
	params: { id: "ID da montagem" },
	errors: ["ERR_API_SETTING_NOT_FOUND"],
}), authenticate(), validateRequest({
	id: JoiEntityId.required(),
}), wrapAsync(async (req, res) => {
	const { payload } = res.locals;
	const setting = await SettingBaseRepo.findById(payload.id);
	if (!setting) throw new Error("ERR_API_SETTING_NOT_FOUND");
	await SettingBaseRepo.remove(setting);
	res.sendResult();
}));
