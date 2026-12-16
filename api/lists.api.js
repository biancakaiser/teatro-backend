const routes = require("express").Router();
const RateLimit = require("express-rate-limit");
const Joi = require("joi");

const {
  wrapAsync, authenticate, validateRequest, describeRoute,
} = require("./middleware");
const {
  ref, text, number, object, arrayOf,
} = require("../swagger/helpers");
const {
  GenreBaseRepo,
  RoleBaseRepo,
  NationalityBaseRepo,
  LanguageBaseRepo,
  PersonBaseRepo,
  CompanyBaseRepo,
  TheaterBaseRepo,
  PlayBaseRepo,
  JobBaseRepo,
  ResourceBaseRepo,
  ResponsibleBaseRepo,
} = require("../repositories/repositories.js");
const { getConnection } = require("../core/database.js");
const { JoiEntityId } = require("../core/utils/general.js");
const { getRemoteUrl } = require("../upload.js");
const { UserRolesEnum } = require("../entities/user.entity.js");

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

const availableModels = {
  Genre: GenreBaseRepo,
  Role: RoleBaseRepo,
  Nationality: NationalityBaseRepo,
  Language: LanguageBaseRepo,
};

const getClass = (className) => {
  if (className in availableModels) {
    return availableModels[className];
  }
  throw Error(`Invalid class ${className}`);
};

// Descrições repetidas na documentação
const listName = "Lista: Genre (gêneros), Role (funções), Nationality (nacionalidades) ou Language (idiomas)";
const idAndName = object({ id: number("ID"), name: text("Nome") });
const nationalityOption = object({
  nationalityId: number("ID da nacionalidade"),
  nationalityName: text("Nome da nacionalidade"),
});

routes.post(
  "/add",
  describeRoute({
    summary: "Adiciona uma entrada a uma lista",
    description: "A resposta traz uma lista com um item, e o `id` volta nulo.",
    params: { listName, name: { description: "Nome da nova entrada", example: "Opereta" } },
    response: { entity: arrayOf(ref("ListEntry")) },
  }),
  authenticate(),
  validateRequest({
    listName: Joi.string().valid(Object.keys(availableModels)).required(),
    name: Joi.string().max(255).required(),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    const entity = await getClass(payload.listName).insert({
      name: payload.name,
    });

    res.sendResult({ entity });
  }),
);

routes.post(
  "/updateSponsor",
  describeRoute({
    summary: "Altera um patrocinador",
    description: "Só `description` e `origin` são gravados. `UUID` é obrigatório, mas não é usado, e `url` é ignorado.",
    params: {
      id: "ID do patrocinador",
      UUID: "UUID da imagem",
      description: "Descrição do patrocinador",
      origin: "Fonte ou link do patrocinador",
      url: "Endereço da imagem (ignorado)",
    },
    errors: ["ERR_NOT_FOUND"],
  }),
  authenticate(),
  validateRequest({
    id: JoiEntityId,
    UUID: Joi.string().required(),
    description: Joi.string().allow(""),
    origin: Joi.string().max(255).allow(""),
    url: Joi.string().max(255).allow(""),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    const { id, description, origin } = payload;
    let sponsor = await ResourceRepository.findById(id);
    if (!sponsor) {
      throw new Error("ERR_NOT_FOUND");
    }
    sponsor.origin = origin;
    sponsor.description = description;
    sponsor = await ResourceRepository.update(sponsor, [
      "description",
      "origin",
    ]);

    res.sendResult({});
  }),
);

routes.post(
  "/listSponsors",
  describeRoute({
    summary: "Lista os patrocinadores para administração",
    description: "Só os patrocinadores com imagem pública. Para o site, use `/lists/getSponsors`.",
    response: {
      sponsors: arrayOf(object({
        origin: text("Fonte ou link do patrocinador"),
        url: text("Endereço da imagem"),
        description: text("Descrição do patrocinador"),
        UUID: text("UUID da imagem"),
        id: number("ID do patrocinador"),
      })),
    },
  }),
  authenticate(),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    const sponsors = await ResourceBaseRepo.find({
      sponsor: true,
      private: false,
    });
    res.sendResult({
      sponsors: sponsors.map(({
        origin, URL, description, UUID, id,
      }) => ({
        origin,
        url: URL,
        description,
        UUID,
        id,
      })),
    });
  }),
);

routes.post(
  "/uploadSponsorPicture",
  describeRoute({
    summary: "Cria um patrocinador a partir da imagem",
    description: "Depois do envio, use `/lists/updateSponsor` para gravar descrição e fonte.",
    upload: true,
    response: {
      id: number("ID do patrocinador"),
      UUID: text("UUID da imagem"),
      url: text("Endereço da imagem"),
    },
  }),
  authenticate(),
  wrapAsync(async (req, res) => {
    const localSource = await ResourceRepository.saveLocal(req);
    localSource.sponsor = 1;
    const remoteSource = await ResourceRepository.saveRemote(localSource);

    res.sendResult({
      id: remoteSource.id,
      UUID: remoteSource.UUID,
      url: remoteSource.URL,
    });
  }),
);

routes.post(
  "/deleteSponsor/:id",
  describeRoute({
    summary: "Exclui um patrocinador",
    params: { id: "ID do patrocinador" },
    errors: ["ERR_NOT_FOUND"],
  }),
  authenticate([UserRolesEnum.ADMIN]),
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const sponsor = await ResourceBaseRepo.findById(id);
    if (!sponsor) {
      throw new Error("ERR_NOT_FOUND");
    }
    await ResourceBaseRepo.remove(sponsor);

    res.sendResult();
  }),
);

routes.post(
  "/update",
  describeRoute({
    summary: "Altera o nome de uma entrada",
    params: { listName, id: "ID da entrada", name: { description: "Novo nome da entrada", example: "Opereta" } },
    response: ref("ListEntry"),
  }),
  authenticate(),
  validateRequest({
    listName: Joi.string().valid(Object.keys(availableModels)).required(),
    id: JoiEntityId,
    name: Joi.string().max(255).required(),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    const entity = await getClass(payload.listName).update(
      { id: payload.id, name: payload.name },
      ["name"],
    );
    res.sendResult(entity.sanitized());
  }),
);

routes.post(
  "/delete",
  describeRoute({
    summary: "Exclui uma entrada de uma lista",
    params: { listName, id: "ID da entrada" },
    errors: ["ERR_NOT_FOUND"],
  }),
  authenticate(),
  validateRequest({
    listName: Joi.string().valid(Object.keys(availableModels)).required(),
    id: JoiEntityId,
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    const entity = await getClass(payload.listName).findById(payload.id);
    if (!entity) throw new Error("ERR_NOT_FOUND");
    await getClass(payload.listName).remove(entity);

    res.sendResult();
  }),
);

routes.post(
  "/getEntries",
  describeRoute({
    summary: "Lista as entradas de uma lista",
    params: { listName },
    response: { entries: arrayOf(ref("ListEntry")) },
  }),
  authenticate(),
  validateRequest({
    listName: Joi.string().valid(Object.keys(availableModels)).required(),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    const entities = await getClass(payload.listName).find({});

    res.sendResult({ entries: entities.map(entity => entity.sanitized()) });
  }),
);

routes.post(
  "/getSearchEntries",
  describeRoute({
    summary: "Lista as opções dos filtros de busca",
    description: "Reúne, em uma só chamada, as opções usadas em `/search/presentations` e `/search/people`.",
    response: {
      genres: arrayOf(idAndName),
      roles: arrayOf(idAndName),
      nationalities: arrayOf(idAndName),
      languages: arrayOf(idAndName),
      companies: arrayOf(idAndName),
      theaters: arrayOf(idAndName),
      plays: arrayOf(idAndName),
      jobs: {
        type: "object",
        description: "Pessoas agrupadas pelo nome da profissão principal",
        additionalProperties: arrayOf(idAndName),
      },
    },
  }),
  wrapAsync(async (req, res) => {
    const [
      genres,
      roles,
      nationalities,
      languages,
      companies,
      theaters,
      plays,
      personJobList,
    ] = await Promise.all([
      GenreBaseRepo.find({}, ["id", "name"]),
      RoleBaseRepo.find({}, ["id", "name"]),
      NationalityBaseRepo.find({}, ["id", "name"]),
      LanguageBaseRepo.find({}, ["id", "name"]),
      CompanyBaseRepo.find({}, ["id", "name"]),
      TheaterBaseRepo.find({}, ["id", "name"]),
      PlayBaseRepo.find({}, ["id", "name"]),
      PersonBaseRepo.queryBuilder((qb) => {
        qb.select(`${PersonBaseRepo.tableName}.id`, "artistName as name")
          .innerJoin(`${RoleBaseRepo.tableName} as Role`, { roleId: "Role.id" })
          .select("Role.name as role")
          .orderBy("artistName")
          .groupBy("id", "role");
      }),
    ]);

    const jobs = personJobList.reduce((previous, current) => {
      if (!(current.role in previous)) previous[current.role] = [];
      previous[current.role].push({ id: current.id, name: current.name });
      return previous;
    }, {});

    res.sendResult({
      genres: genres.map(item => item.sanitized()),
      roles: roles.map(item => item.sanitized()),
      nationalities: nationalities.map(item => item.sanitized()),
      languages: languages.map(item => ({ id: item.id, name: item.name })),
      companies: companies.map(item => ({ id: item.id, name: item.name })),
      theaters: theaters.map(item => ({ id: item.id, name: item.name })),
      plays: plays.map(item => ({ id: item.id, name: item.name })),
      jobs,
    });
  }),
);

routes.post(
  "/getNationalitiesPresentation",
  describeRoute({
    summary: "Lista as nacionalidades usadas em peças e companhias",
    response: {
      nationalitiesPlay: arrayOf(nationalityOption, "Nacionalidades com ao menos uma peça"),
      nationalitiesCompany: arrayOf(nationalityOption, "Nacionalidades com ao menos uma companhia"),
    },
  }),
  wrapAsync(async (req, res) => {
    const nationalitiesPlay = await getConnection()("Play")
      .select(
        "Play.nationalityId as nationalityId",
        "Nationality.name as nationalityName",
      )
      .join("Nationality", "Nationality.id", "=", "Play.nationalityId")
      .groupBy("nationalityId", "nationalityName");

    const nationalitiesCompany = await getConnection()("Company")
      .select(
        "Company.nationalityId as nationalityId",
        "Nationality.name as nationalityName",
      )
      .join("Nationality", "Nationality.id", "=", "Company.nationalityId")
      .groupBy("nationalityId", "nationalityName");

    const nationalitiesPresentation = {
      nationalitiesPlay,
      nationalitiesCompany,
    };

    res.sendResult(nationalitiesPresentation);
  }),
);

routes.post(
  "/getNationalitiesPerson",
  describeRoute({
    summary: "Lista as nacionalidades usadas em pessoas",
    response: { nationalitiesPerson: arrayOf(nationalityOption) },
  }),
  wrapAsync(async (req, res) => {
    const nationalitiesPersonSearch = await getConnection()("Person")
      .select(
        "Person.nationalityId as nationalityId",
        "Nationality.name as nationalityName",
      )
      .join("Nationality", "Nationality.id", "=", "Person.nationalityId")
      .groupBy("nationalityId", "nationalityName");

    const nationalitiesPerson = {
      nationalitiesPerson: nationalitiesPersonSearch,
    };

    res.sendResult(nationalitiesPerson);
  }),
);

routes.post(
  "/getSponsors",
  describeRoute({
    summary: "Lista os patrocinadores para o site",
    response: {
      sponsors: arrayOf(object({
        url: text("Endereço da imagem"),
        description: text("Descrição do patrocinador"),
        origin: text("Fonte ou link do patrocinador"),
      })),
    },
  }),
  wrapAsync(async (req, res) => {
    const sponsors = await ResourceBaseRepo.find({
      sponsor: true,
    });

    res.sendResult({
      sponsors: sponsors.map(sponsor => ({
        url: sponsor.URL,
        description: sponsor.description,
        origin: sponsor.origin,
      })),
    });
  }),
);
