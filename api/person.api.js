/* eslint-disable linebreak-style */
/* eslint-disable indent */
const routes = require("express").Router();

const Joi = require("joi");
const RateLimit = require("express-rate-limit");

const Person = require("../_model/person.model");

const {
  wrapAsync, authenticate, validateRequest, describeRoute,
} = require("./middleware");
const fields = require("../swagger/fields");
const {
  ref, text, number, object, arrayOf, extend,
} = require("../swagger/helpers");
const { GenderEnum } = require("../entities/person.entity");
const {
  PersonBaseRepo,
  JobBaseRepo,
  RoleBaseRepo,
  ConceptionBaseRepo,
  CompanyBaseRepo,
  PlayBaseRepo,
  ResourceRelationBaseRepo,
  NationalityBaseRepo,
} = require("../repositories/repositories");
const ResourceRepository = require("../repositories/resource.repository");
const { Job } = require("../entities/job.entity");
const { Role } = require("../entities/role.entity");
const { JoiEntityId, makeDateTime } = require("../core/utils/general");

// ///////////////////////////////////////////////////////////////////////

const personAPILimiter = new RateLimit({
  windowMs: 5 * 60 * 1000, // 5 minute window
  max: 200, // requests per windowMs
  delayAfter: 100,
  delayMs: 1000,
});

routes.use(personAPILimiter);

// ///////////////////////////////////////////////////////////////////////

module.exports = routes;

routes.post(
  "/create",
  describeRoute({
    summary: "Cria uma pessoa",
    description: "O `id` da nova pessoa volta nulo na resposta.",
    params: fields.person,
    response: { newPerson: ref("Person") },
  }),
  authenticate(),
  validateRequest({
    visible: Joi.number().allow(null),
    civilName: Joi.string().allow("", null),
    artistName: Joi.string().required(),
    gender: Joi.string().allow("", null),
    race: Joi.string().allow("", null),
    expertise: Joi.string().allow("", null),
    nationalityId: JoiEntityId.allow(null),
    roleId: JoiEntityId.allow(null),
    birthDate: Joi.string().allow("", null),
    birthPlace: Joi.string().allow("", null),
    deathDate: Joi.string().allow("", null),
    deathPlace: Joi.string().allow("", null),
    personalPath: Joi.string().allow("", null),
    professionalPath: Joi.string().allow("", null),
    notes: Joi.string().allow("", null),
    bibliography: Joi.string().allow("", null),
    citation: Joi.string().allow("", null),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    const {
      visible, gender, race, ...data
    } = payload;
    let person = {
      visible: !!visible,
      gender: Object.values(GenderEnum).includes(gender) ? gender : null,
      race: race || null,
      ...data,
    };

    person = (await PersonBaseRepo.insert(person))[0];

    res.sendResult({ newPerson: person.sanitized() });
  }),
);

routes.post(
  "/getInfo",
  describeRoute({
    summary: "Consulta os dados de uma pessoa",
    description: "Para incluir fotos, concepções e trabalhos, use `/person/getRecord`.",
    params: { personId: "ID da pessoa" },
    response: { person: ref("Person") },
    errors: ["ERR_API_PERSON_NOT_FOUND"],
  }),
  validateRequest({
    personId: JoiEntityId,
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    const foundPerson = await PersonBaseRepo.findById(payload.personId);
    if (!foundPerson) throw new Error("ERR_API_PERSON_NOT_FOUND");
    res.sendResult({ person: foundPerson.sanitized() });
  }),
);

routes.post(
  "/update",
  describeRoute({
    summary: "Altera uma pessoa",
    description: "Só os campos enviados são alterados.",
    params: { personId: "ID da pessoa", ...fields.person },
    response: { person: ref("Person") },
    errors: ["ERR_API_PERSON_NOT_FOUND"],
  }),
  authenticate(),
  validateRequest({
    personId: JoiEntityId.required(),
    visible: Joi.number().max(1).allow(null),
    civilName: Joi.string().allow("", null),
    artistName: Joi.string().allow("", null),
    gender: Joi.string().allow("", null),
    race: Joi.string().allow("", null),
    roleId: JoiEntityId.allow(null),
    expertise: Joi.string().allow("", null),
    nationalityId: JoiEntityId.allow(null),
    birthDate: Joi.string().allow("", null),
    birthPlace: Joi.string().allow("", null),
    deathDate: Joi.string().allow("", null),
    deathPlace: Joi.string().allow("", null),
    personalPath: Joi.string().allow("", null),
    professionalPath: Joi.string().allow("", null),
    notes: Joi.string().allow("", null),
    bibliography: Joi.string().allow("", null),
    citation: Joi.string().allow("", null),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    let person = await PersonBaseRepo.findById(payload.personId);

    if (!person) throw new Error("ERR_API_PERSON_NOT_FOUND");

    Reflect.deleteProperty(payload, "personId");
    const { gender, race, ...data } = payload;

    Object.assign(person, data);

    person.gender = Object.values(GenderEnum).includes(gender) ? gender : null;
    person.race = race || null;
    person = await PersonBaseRepo.update(person, Object.keys(payload));

    res.sendResult({ person: person.sanitized() });
  }),
);

routes.post(
  "/uploadPicture/:personId",
  describeRoute({
    summary: "Envia uma foto da pessoa",
    params: { personId: "ID da pessoa" },
    upload: true,
    response: { UUID: text("UUID da foto"), url: text("Endereço da foto") },
    errors: ["ERR_API_PERSON_NOT_FOUND"],
  }),
  authenticate(),
  wrapAsync(async (req, res) => {
    const { personId } = req.params;

    const person = await PersonBaseRepo.findById(personId);
    if (!person) throw new Error("ERR_API_PERSON_NOT_FOUND");

    const localSource = await ResourceRepository.saveLocal(req);
    const remoteSource = await ResourceRepository.saveRemote(localSource);

    await ResourceRelationBaseRepo.insert({ UUID: remoteSource.UUID, personId: person.id });

    res.sendResult({ UUID: remoteSource.UUID, url: remoteSource.URL });
  }),
);

routes.post(
  "/removePicture",
  describeRoute({
    summary: "Remove uma foto da pessoa",
    params: { personId: "ID da pessoa", UUID: "UUID da foto" },
  }),
  authenticate(),
  validateRequest({
    personId: JoiEntityId,
    UUID: Joi.string().required(),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    const foundPerson = await Person.findById(payload.personId);
    await ResourceRepository.delete(payload.UUID);
    res.sendResult();
  }),
);

routes.post(
  "/delete",
  describeRoute({
    summary: "Exclui uma pessoa",
    params: { personId: "ID da pessoa" },
    errors: ["ERR_API_PERSON_NOT_FOUND"],
  }),
  authenticate(),
  validateRequest({
    personId: JoiEntityId,
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    const foundperson = await PersonBaseRepo.findById(payload.personId);
    if (!foundperson) throw new Error("ERR_API_PERSON_NOT_FOUND");
    await PersonBaseRepo.remove(foundperson);

    res.sendResult();
  }),
);

routes.post(
  "/addRole",
  describeRoute({
    summary: "Cadastra uma função",
    description: "Se já existir uma função com esse nome, devolve o ID dela. Não vincula a função a uma pessoa: para isso, use `/person/addJob`.",
    params: { name: { description: "Nome da função", example: "Cenógrafo" } },
    response: { roleId: number("ID da função") },
  }),
  authenticate(),
  validateRequest({
    name: Joi.string().required(),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    let role = await RoleBaseRepo.findOne({ name: payload.name });
    if (!role) {
      role = (await RoleBaseRepo.insert(new Role({ name: payload.name })))[0];
    }

    const roleId = await Person.addRole(payload.name.toUpperCase());

    res.sendResult({ roleId });
  }),
);

routes.post(
  "/addJob",
  describeRoute({
    summary: "Adiciona um trabalho à pessoa",
    description: "Vincula a pessoa a uma companhia, em determinada função. O `jobId` volta nulo na resposta.",
    params: fields.job,
    response: { jobId: number("ID do trabalho", { nullable: true }) },
    errors: ["ERR_API_PERSON_NOT_FOUND"],
  }),
  authenticate(),
  validateRequest({
    firstDate: Joi.date().allow(null),
    lastDate: Joi.date().allow(null),
    personId: JoiEntityId,
    companyId: JoiEntityId,
    roleId: JoiEntityId,
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    const person = await PersonBaseRepo.findById(payload.personId);
    if (!person) throw Error("ERR_API_PERSON_NOT_FOUND");

    const job = new Job({
      personId: payload.personId,
      companyId: payload.companyId,
      roleId: payload.roleId,
    });

    if (payload.firstDate) {
      job.firstDate = makeDateTime(payload.firstDate);
      job.firstDate.setHours(job.firstDate.getHours() + 4);
    }

    if (payload.lastDate) {
      job.lastDate = makeDateTime(payload.lastDate);
      job.lastDate.setHours(job.lastDate.getHours() + 4);
    }

    const { id: jobId } = (await JobBaseRepo.insert(job))[0];

    res.sendResult({ jobId });
  }),
);

routes.post(
  "/removeJob",
  describeRoute({
    summary: "Remove um trabalho",
    params: { jobId: "ID do trabalho" },
  }),
  authenticate(),
  validateRequest({
    jobId: JoiEntityId,
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    await JobBaseRepo.remove({ id: payload.jobId });
    res.sendResult();
  }),
);

routes.post(
  "/updateJob",
  describeRoute({
    summary: "Altera as datas de um trabalho",
    params: { jobId: "ID do trabalho", firstDate: fields.job.firstDate, lastDate: fields.job.lastDate },
    example: { jobId: 1, firstDate: "1950-01-31", lastDate: "1955-01-31" },
  }),
  authenticate(),
  validateRequest({
    jobId: JoiEntityId,
    firstDate: Joi.date().allow(null),
    lastDate: Joi.date().allow(null),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    if (payload.firstDate) {
      payload.firstDate = makeDateTime(payload.firstDate);
      payload.firstDate.setHours(payload.firstDate.getHours() + 4);
    }

    if (payload.lastDate) {
      payload.lastDate = makeDateTime(payload.lastDate);
      payload.lastDate.setHours(payload.lastDate.getHours() + 4);
    }

    await JobBaseRepo.update(
      {
        id: payload.jobId,
        firstDate: payload.firstDate,
        lastDate: payload.lastDate,
      },
      ["firstDate", "lastDate"],
    );
    res.sendResult();
  }),
);

routes.post(
  "/getRecord",
  describeRoute({
    summary: "Consulta a ficha completa de uma pessoa",
    description: "Inclui fotos, concepções (participação em peças) e trabalhos em companhias.",
    params: { personId: "ID da pessoa" },
    response: {
      person: extend("Person", { nationality: text("Nome da nacionalidade") }),
      pictures: arrayOf(ref("Picture")),
      conceptions: arrayOf(extend("Conception", { play: ref("Play"), role: ref("ListEntry") })),
      jobs: arrayOf(extend("Job", { company: ref("Company"), role: ref("ListEntry") })),
    },
    errors: ["ERR_API_PERSON_NOT_FOUND"],
  }),
  validateRequest({
    personId: JoiEntityId,
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    const foundPerson = await PersonBaseRepo.findById(payload.personId);
    if (!foundPerson) throw Error("ERR_API_PERSON_NOT_FOUND");

    const pictures = await ResourceRepository.findPictures(foundPerson);
    const foundJobs = await JobBaseRepo.find({ personId: foundPerson.id });
    const foundConceptions = await ConceptionBaseRepo.find({
      personId: foundPerson.id,
    });

    if (foundPerson.nationalityId) {
      const nationality = await NationalityBaseRepo.findById(foundPerson.nationalityId);
      foundPerson.nationality = nationality.name;
    }

    const jobs = [];
    if (foundJobs) {
      await Promise.all(
        foundJobs.map(async (job) => {
          if ([1, 3, 4, 5, 18, 21].indexOf(job.roleId) !== -1) return; // retira as concepcoes
          const newJob = job;
          const company = await CompanyBaseRepo.findById(job.companyId);
          const role = await RoleBaseRepo.findById(job.roleId);

          jobs.push({ ...newJob, company, role });
        }),
      );
    }

    const conceptions = [];
    await Promise.all(
      foundConceptions.map(async (conception) => {
        const newConception = conception;
        const play = await PlayBaseRepo.findById(conception.playId);
        const role = await RoleBaseRepo.findById(conception.roleId);

        conceptions.push({ ...newConception, play, role });
      }),
    );

    // eslint-disable-next-line object-curly-newline
    res.sendResult({
      person: foundPerson.sanitized(),
      pictures,
      conceptions,
      jobs,
    });
  }),
);

routes.post(
  "/getAll",
  describeRoute({
    summary: "Lista as pessoas",
    description: "Devolve todos os campos. Se bastarem os nomes, use `/person/getAllNames`, mais leve.",
    response: { persons: arrayOf(ref("Person")) },
  }),
  wrapAsync(async (req, res) => {
    const persons = await PersonBaseRepo.find();

    res.sendResult({ persons: persons.map(person => person.sanitized()) });
  }),
);

routes.post(
  "/getAllNames",
  describeRoute({
    summary: "Lista os nomes das pessoas",
    response: {
      people: arrayOf(object({
        id: number("ID da pessoa"),
        artistName: text("Nome artístico"),
        civilName: text("Nome civil"),
      })),
    },
  }),
  wrapAsync(async (req, res) => {
    const people = await PersonBaseRepo.find({}, [
      "id",
      "artistName",
      "civilName",
    ]);

    res.sendResult({
      people: people.map(({ id, artistName, civilName }) => ({
        id,
        artistName,
        civilName,
      })),
    });
  }),
);
