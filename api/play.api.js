const routes = require("express").Router();

const Joi = require("joi");
const RateLimit = require("express-rate-limit");

const Play = require("../_model/play.model.js");
const Resource = require("../_model/resource.model.js");

const { Conception } = require("../entities/conception.entity.js");

const {
  wrapAsync, authenticate, validateRequest, describeRoute,
} = require("./middleware");
const fields = require("../swagger/fields");
const {
  ref, text, arrayOf, extend,
} = require("../swagger/helpers");
const {
  PlayBaseRepo, PersonBaseRepo, RoleBaseRepo, ConceptionBaseRepo, SettingBaseRepo, LanguageBaseRepo, CompanyBaseRepo, NationalityBaseRepo, GenreBaseRepo, ResourceRelationBaseRepo,
} = require("../repositories/repositories.js");
const { JoiEntityId } = require("../core/utils/general.js");
const ResourceRepository = require("../repositories/resource.repository.js");

routes.use(
  new RateLimit({
    windowMs: 5 * 60 * 1000, // 5 minute window
    max: 200, // requests per windowMs
    delayAfter: 100,
    delayMs: 1000,
  }),
);

module.exports = routes;

routes.post(
  "/create",
  describeRoute({
    summary: "Cria uma peça",
    description: "O `id` da nova peça volta nulo na resposta.",
    params: fields.play,
    response: { play: ref("Play") },
  }),
  authenticate(),
  validateRequest({
    name: Joi.string().max(255).required(),
    globalFirstDate: Joi.string().allow("", null),
    spFirstDate: Joi.string().allow("", null),
    pressReleases: Joi.string().allow("", null),
    pressReviews: Joi.string().allow("", null),
    bibliography: Joi.string().allow("", null),
    source: Joi.string().allow("", null),
    citation: Joi.string().allow("", null),
    nationalityId: JoiEntityId.allow(null),
    languageId: JoiEntityId.allow(null),
    genreId: JoiEntityId.allow(null),
    authorId: JoiEntityId.allow(null),
    visible: Joi.number().allow(null),
    originalName: Joi.string().allow("", null),
    referencePlay: Joi.string().allow("", null),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    const play = (await PlayBaseRepo.insert(payload))[0];

    res.sendResult({ play: play.sanitized() });
  }),
);

routes.post(
  "/getInfo",
  describeRoute({
    summary: "Consulta os dados de uma peça",
    description: "Para incluir montagens, concepções e fotos, use `/play/getRecord`, que é pública.",
    params: { playId: "ID da peça" },
    response: { play: ref("Play") },
    errors: ["ERR_API_PLAY_NOT_FOUND"],
  }),
  authenticate(),
  validateRequest({
    playId: JoiEntityId.required(),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    const play = await PlayBaseRepo.findById(payload.playId);
    if (!play) throw new Error("ERR_API_PLAY_NOT_FOUND");
    res.sendResult({ play: play.sanitized() });
  }),
);

routes.post(
  "/update",
  describeRoute({
    summary: "Altera uma peça",
    description: "Só os campos enviados são alterados.",
    params: { playId: "ID da peça", ...fields.play },
    response: { play: ref("Play") },
    errors: ["ERR_API_PLAY_NOT_FOUND"],
  }),
  authenticate(),
  validateRequest({
    playId: JoiEntityId,
    name: Joi.string().max(255).allow(""),
    globalFirstDate: Joi.string().allow("", null),
    spFirstDate: Joi.string().allow("", null),
    pressReleases: Joi.string().allow("", null),
    pressReviews: Joi.string().allow("", null),
    bibliography: Joi.string().allow("", null),
    source: Joi.string().allow("", null),
    citation: Joi.string().allow("", null),
    nationalityId: JoiEntityId.allow(null),
    languageId: JoiEntityId.allow(null),
    genreId: JoiEntityId.allow(null),
    authorId: JoiEntityId.allow(null),
    visible: Joi.number().allow(null),
    originalName: Joi.string().allow("", null),
    referencePlay: Joi.string().allow("", null),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    const { playId, ...data } = payload;

    let play = await PlayBaseRepo.findById(playId);
    if (!play) throw new Error("ERR_API_PLAY_NOT_FOUND");
    Object.assign(play, data);
    play = await PlayBaseRepo.update(play, Object.keys(data));

    res.sendResult({ play: play.sanitized() });
  }),
);

routes.post(
  "/addConception",
  describeRoute({
    summary: "Adiciona uma concepção à peça",
    description: "Vincula uma pessoa à peça, em determinada função. O `id` volta nulo na resposta.",
    params: fields.conception,
    response: { conception: ref("Conception") },
    errors: ["ERR_API_PLAY_NOT_FOUND", "ERR_API_NOT_FOUND"],
  }),
  authenticate(),
  validateRequest({
    playId: JoiEntityId,
    personId: JoiEntityId,
    roleId: JoiEntityId,
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    const play = await PlayBaseRepo.findById(payload.playId);
    if (!play) throw new Error("ERR_API_PLAY_NOT_FOUND");
    const person = await PersonBaseRepo.findById(payload.personId);
    const role = await RoleBaseRepo.findById(payload.roleId);

    if (!person || !role) {
      throw new Error("ERR_API_NOT_FOUND");
    }

    const conception = (await ConceptionBaseRepo.insert(new Conception({
      playId: play.id,
      roleId: role.id,
      personId: person.id,
    })))[0];

    conception.person = person.sanitized();
    conception.role = role.sanitized();
    conception.play = play.sanitized();

    res.sendResult({ conception: conception.sanitized() });
  }),
);

routes.post(
  "/removeConception",
  describeRoute({
    summary: "Remove uma concepção da peça",
    params: { playId: "ID da peça", conceptionId: "ID da concepção" },
    response: { play: ref("Play") },
    errors: ["ERR_API_PLAY_NOT_FOUND"],
  }),
  authenticate(),
  validateRequest({
    playId: JoiEntityId,
    conceptionId: JoiEntityId,
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    const play = await PlayBaseRepo.findById(payload.playId);
    if (!play) throw new Error("ERR_API_PLAY_NOT_FOUND");
    const conception = await ConceptionBaseRepo.findById(payload.conceptionId);
    if (conception) {
      await ConceptionBaseRepo.remove(conception);
    }
    res.sendResult({ play: play.sanitized() });
  }),
);

routes.post(
  "/delete",
  describeRoute({
    summary: "Exclui uma peça",
    params: { id: "ID da peça" },
    errors: ["ERR_API_PLAY_NOT_FOUND"],
  }),
  authenticate(),
  validateRequest({
    id: Joi.number().required(),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    const play = await PlayBaseRepo.findById(payload.id);
    if (!play) throw new Error("ERR_API_PLAY_NOT_FOUND");
    await PlayBaseRepo.remove(play);
    res.sendResult();
  }),
);

routes.post(
  "/getRecord",
  describeRoute({
    summary: "Consulta a ficha completa de uma peça",
    description: "Inclui montagens, concepções e fotos.",
    params: { playId: "ID da peça" },
    response: {
      play: extend("Play", {
        genre: text("Nome do gênero"),
        nationality: text("Nome da nacionalidade"),
        language: text("Nome do idioma"),
        author: ref("Person"),
      }),
      settings: arrayOf(extend("Setting", { language: text("Nome do idioma"), company: ref("Company") })),
      conceptions: arrayOf(extend("Conception", { person: ref("Person"), role: ref("ListEntry") })),
      pictures: arrayOf(ref("Picture")),
    },
    errors: ["ERR_API_PLAY_NOT_FOUND"],
  }),
  validateRequest({
    playId: JoiEntityId,
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    const play = await PlayBaseRepo.findById(payload.playId);
    if (!play) throw Error("ERR_API_PLAY_NOT_FOUND");

    const pictures = await ResourceRepository.findPictures(play);
    const foundSettings = await SettingBaseRepo.find({ playId: play.id });
    const settings = await Promise.all(
      foundSettings.map(async (setting) => {
        const language = ((await LanguageBaseRepo.findById(setting.languageId)) || { name: "" }).name;
        const company = await CompanyBaseRepo.findById(setting.companyId);
        return { ...setting, language, company };
      }),
    );

    const foundConceptions = await ConceptionBaseRepo.find({ playId: play.id });
    const conceptions = await Promise.all(
      foundConceptions.map(async (conception) => {
        const person = await PersonBaseRepo.findById(conception.personId);
        const role = await RoleBaseRepo.findById(conception.roleId);
        return { ...conception, person, role };
      }),
    );

    if (play.genreId) {
      play.genre = ((await GenreBaseRepo.findById(play.genreId)) || { name: "" }).name;
    }
    if (play.nationalityId) {
      play.nationality = ((await NationalityBaseRepo.findById(play.nationalityId)) || { name: "" }).name;
    }
    if (play.languageId) {
      play.language = ((await LanguageBaseRepo.findById(play.languageId)) || { name: "" }).name;
    }
    if (play.authorId) {
      play.author = await PersonBaseRepo.findById(play.authorId);
    }

    res.sendResult({
      play, settings, conceptions, pictures,
    });
  }),
);

routes.post(
  "/uploadPicture/:playId",
  describeRoute({
    summary: "Envia uma foto da peça",
    params: { playId: "ID da peça" },
    upload: true,
    response: { UUID: text("UUID da foto"), url: text("Endereço da foto") },
    errors: ["ERR_API_PLAY_NOT_FOUND"],
  }),
  authenticate(),
  wrapAsync(async (req, res) => {
    const { playId } = req.params;

    const play = await PlayBaseRepo.findById(playId);
    if (!play) throw new Error("ERR_API_PLAY_NOT_FOUND");

    const localSource = await ResourceRepository.saveLocal(req);
    const remoteSource = await ResourceRepository.saveRemote(localSource);

    await ResourceRelationBaseRepo.insert({ UUID: remoteSource.UUID, playId: play.id });

    res.sendResult({ UUID: remoteSource.UUID, url: remoteSource.URL });
  }),
);

routes.post(
  "/removePicture",
  describeRoute({
    summary: "Remove as fotos da peça",
    description: "**Atenção:** hoje esta rota desvincula **todas** as fotos da peça, e não só a do `UUID` informado.",
    params: { playId: "ID da peça", UUID: "UUID da foto" },
    errors: ["ERR_API_PLAY_NOT_FOUND"],
  }),
  authenticate(),
  validateRequest({
    playId: JoiEntityId,
    UUID: Joi.string().required(),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    const play = await Play.findById(payload.playId);
    if (!play) throw new Error("ERR_API_PLAY_NOT_FOUND");

    await ResourceRelationBaseRepo.queryBuilder((qb) => {
      qb.where("playId", "=", play.id).delete();
    });

    res.sendResult();
  }),
);

routes.post(
  "/getAll",
  describeRoute({
    summary: "Lista as peças",
    response: { plays: arrayOf(ref("Play")) },
  }),
  wrapAsync(async (req, res) => {
    const plays = await PlayBaseRepo.find();
    res.sendResult({ plays: plays.map(play => play.sanitized()) });
  }),
);
