const routes = require("express").Router();

const Joi = require("joi");
const RateLimit = require("express-rate-limit");

const TheaterModel = require("../_model/theater.model");
const { Theater } = require("../entities/theater.entity");
const TheaterRepository = require("../repositories/theater.repository");
const ResourceRepository = require("../repositories/resource.repository");

const {
  PersonBaseRepo,
  ResourceBaseRepo,
  ResponsibleBaseRepo,
  RoleBaseRepo,
  TheaterBaseRepo,
  ResourceRelationBaseRepo,
} = require("../repositories/repositories");

const {
  wrapAsync, authenticate, validateRequest, describeRoute,
} = require("./middleware");
const fields = require("../swagger/fields");
const {
  ref, text, arrayOf, extend,
} = require("../swagger/helpers");
const { Responsible } = require("../entities/responsible.entity");
const { flattenEntities } = require("../core/utils/objects");
const { Person } = require("../entities/person.entity");
const { JoiEntityId } = require("../core/utils/general");

// ///////////////////////////////////////////////////////////////////////

const theaterAPILimiter = new RateLimit({
  windowMs: 5 * 60 * 1000, // 5 minute window
  max: 200, // requests per windowMs
  delayAfter: 100,
  delayMs: 1000,
});

routes.use(theaterAPILimiter);

// ///////////////////////////////////////////////////////////////////////

routes.post(
  "/create",
  describeRoute({
    summary: "Cria um teatro",
    description: "O `id` do novo teatro volta nulo na resposta.",
    params: fields.theater,
    response: { newTheater: ref("Theater") },
  }),
  authenticate(),
  validateRequest({
    name: Joi.string().required(),
    foundationAddress: Joi.string().allow("", null),
    foundationDate: Joi.string().allow("", null),
    neighborhood: Joi.string().allow("", null),
    currentAddress: Joi.string().allow("", null),
    dissolutionDate: Joi.string().allow("", null),
    dissolutionReason: Joi.string().allow("", null),
    seatsNumber: Joi.string().allow("", null),
    kind: Joi.string().allow("", null),
    history: Joi.string().allow("", null),
    notes: Joi.string().allow("", null),
    bibliography: Joi.string().allow("", null),
    otherNames: Joi.string().allow("", null),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    const theater = (await TheaterBaseRepo.insert(payload))[0];

    res.sendResult({ newTheater: theater.sanitized() });
  }),
);

routes.post(
  "/update",
  describeRoute({
    summary: "Altera um teatro",
    description: "Só os campos enviados são alterados.",
    params: { theaterId: "ID do teatro", ...fields.theater },
    response: { theater: ref("Theater") },
    errors: ["ERR_API_THEATER_NOT_FOUND"],
  }),
  authenticate(),
  validateRequest({
    theaterId: JoiEntityId.required(),
    name: Joi.string().allow("", null),
    foundationAddress: Joi.string().allow("", null),
    foundationDate: Joi.string().allow("", null),
    neighborhood: Joi.string().allow("", null),
    currentAddress: Joi.string().allow("", null),
    dissolutionDate: Joi.string().allow("", null),
    dissolutionReason: Joi.string().allow("", null),
    seatsNumber: Joi.string().allow("", null),
    kind: Joi.string().allow("", null),
    history: Joi.string().allow("", null),
    notes: Joi.string().allow("", null),
    bibliography: Joi.string().allow("", null),
    otherNames: Joi.string().allow("", null),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    let theater = await TheaterRepository.findById(payload.theaterId);
    if (!theater) {
      throw new Error("ERR_API_THEATER_NOT_FOUND");
    }

    payload.theaterId = undefined;
    delete payload.theaterId;

    Object.entries(payload).forEach(
      ([key, value]) => (theater[key] = value),
    );
    theater = await TheaterRepository.update(theater);

    res.sendResult({ theater: theater.sanitized() });
  }),
);

routes.post(
  "/addResponsible",
  describeRoute({
    summary: "Adiciona um responsável ao teatro",
    description: "Sem `role`, é gravado como `TENANT`. A resposta traz uma lista com um item, e o `id` volta nulo.",
    params: fields.responsible,
    example: { theaterId: 1, personId: 1, role: "OWNER", firstDate: "1950-01-31" },
    response: { newResponsible: arrayOf(ref("Responsible")) },
    errors: ["ERR_NOT_FOUND"],
  }),
  authenticate(),
  validateRequest({
    theaterId: JoiEntityId,
    personId: JoiEntityId.allow(null),
    firstDate: Joi.string().allow("", null),
    lastDate: Joi.string().allow("", null),
    role: Joi.string().allow("", null),
    name: Joi.string().allow("", null),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    const theater = await TheaterBaseRepo.findById(payload.theaterId);
    if (!theater) throw Error("ERR_NOT_FOUND");

    const basicInfo = Object.assign(payload);
    if (!payload.role) basicInfo.role = "TENANT";

    const responsible = await ResponsibleBaseRepo.insert(basicInfo);

    res.sendResult({ newResponsible: responsible });
  }),
);

routes.post(
  "/removeResponsible",
  describeRoute({
    summary: "Remove um responsável do teatro",
    params: { id: "ID da responsabilidade (não é o ID da pessoa)" },
  }),
  authenticate(),
  validateRequest({
    id: JoiEntityId.required(),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    await TheaterModel.removeResponsible(payload.id);
    res.sendResult();
  }),
);

routes.post(
  "/getInfo",
  describeRoute({
    summary: "Consulta os dados de um teatro",
    description: "Para incluir fotos e responsáveis, use `/theater/getRecord`.",
    params: { theaterId: "ID do teatro" },
    response: { theaterInfo: ref("Theater") },
    errors: ["ERR_API_THEATER_NOT_FOUND"],
  }),
  validateRequest({
    theaterId: JoiEntityId,
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    const theater = await TheaterRepository.findById(payload.theaterId);
    if (!theater) {
      throw new Error("ERR_API_THEATER_NOT_FOUND");
    }

    res.sendResult({ theaterInfo: theater.sanitized() });
  }),
);

routes.post(
  "/delete",
  describeRoute({
    summary: "Exclui um teatro",
    params: { theaterId: "ID do teatro" },
    errors: ["ERR_API_THEATER_NOT_FOUND"],
  }),
  authenticate(),
  validateRequest({
    theaterId: JoiEntityId,
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    const theater = await TheaterRepository.findById(payload.theaterId);
    if (!theater) {
      throw new Error("ERR_API_THEATER_NOT_FOUND");
    }

    await TheaterRepository.remove(theater);

    res.sendResult();
  }),
);

routes.post(
  "/uploadPicture/:theaterId",
  describeRoute({
    summary: "Envia uma foto do teatro",
    params: { theaterId: "ID do teatro" },
    upload: true,
    response: { UUID: text("UUID da foto"), url: text("Endereço da foto") },
    errors: ["ERR_API_THEATER_NOT_FOUND"],
  }),
  authenticate(),
  wrapAsync(async (req, res) => {
    const { theaterId } = req.params;

    const theater = await TheaterBaseRepo.findById(theaterId);
    if (!theater) throw new Error("ERR_API_THEATER_NOT_FOUND");
    const localSource = await ResourceRepository.saveLocal(req);
    const remoteSource = await ResourceRepository.saveRemote(localSource);
    await ResourceRelationBaseRepo.insert({ UUID: remoteSource.UUID, theaterId: theater.id });
    res.sendResult({ UUID: remoteSource.UUID, url: remoteSource.URL });
  }),
);

routes.post(
  "/removePicture",
  describeRoute({
    summary: "Remove uma foto do teatro",
    params: { theaterId: "ID do teatro", UUID: "UUID da foto" },
    errors: ["ERR_API_THEATER_NOT_FOUND"],
  }),
  authenticate(),
  validateRequest({
    theaterId: JoiEntityId,
    UUID: Joi.string().required(),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    const foundTheater = await TheaterBaseRepo.findById(payload.theaterId);
    if (!foundTheater) throw new Error("ERR_API_THEATER_NOT_FOUND");
    await ResourceRepository.delete(payload.UUID);
    res.sendResult();
  }),
);

routes.post(
  "/getAll",
  describeRoute({
    summary: "Lista os teatros",
    response: { theaters: arrayOf(ref("Theater")) },
  }),
  wrapAsync(async (req, res) => {
    const foundTheaters = await TheaterRepository.find({});

    res.sendResult({
      theaters: foundTheaters.map(theater => theater.sanitized()),
    });
  }),
);

routes.post(
  "/getRecord",
  describeRoute({
    summary: "Consulta a ficha completa de um teatro",
    description: "Inclui fotos e responsáveis.",
    params: { theaterId: "ID do teatro" },
    response: {
      theater: ref("Theater"),
      pictures: arrayOf(ref("Picture")),
      responsibles: arrayOf(extend("Responsible", { person: ref("Person") })),
    },
    errors: ["ERR_API_THEATER_NOT_FOUND"],
  }),
  validateRequest({
    theaterId: JoiEntityId,
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    const theater = await TheaterRepository.findById(payload.theaterId);
    if (!theater) throw Error("ERR_API_THEATER_NOT_FOUND");

    const [pictures, responsiblesList] = await Promise.all([
      ResourceRepository.findPictures(theater),
      ResponsibleBaseRepo.queryBuilder((qb) => {
        qb.where("theaterId", "=", theater.id)
          .select(
            ResponsibleBaseRepo.tableColumns //
              .filter(col => !["creationDate", "updatedDate"].includes(col)) //
              .map(col => `${ResponsibleBaseRepo.tableName}.${col}`),
          )
          .innerJoin(`${PersonBaseRepo.tableName} as person`, {
            personId: "person.id",
          })
          .select(
            PersonBaseRepo.tableColumns //
              .filter(col => !["creationDate", "updatedDate"].includes(col)) //
              .map(col => `person.${col} as person_${col}`),
          );
      }),
    ]);

    const responsibles = responsiblesList.map((data) => {
      const responsible = flattenEntities(data);
      responsible.person = new Person(responsible.person).sanitized();
      return new Responsible(responsible).sanitized();
    });

    res.sendResult({
      theater: theater.sanitized(),
      pictures: pictures.map(picture => picture.sanitized()),
      responsibles,
    });
  }),
);

module.exports = routes;
