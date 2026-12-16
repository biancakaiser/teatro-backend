/* eslint-disable linebreak-style */
/* eslint-disable indent */
const routes = require("express").Router();

const Joi = require("joi");
const RateLimit = require("express-rate-limit");

const {
  CompanyBaseRepo, ResourceRelationBaseRepo, JobBaseRepo, PersonBaseRepo,
  NationalityBaseRepo,
  RoleBaseRepo,
} = require("../repositories/repositories.js");
const ResourceRepository = require("../repositories/resource.repository.js");

const {
  wrapAsync, authenticate, validateRequest, describeRoute,
} = require("./middleware");
const fields = require("../swagger/fields");
const {
  ref, text, arrayOf, extend,
} = require("../swagger/helpers");
const { JoiEntityId } = require("../core/utils/general.js");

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
    summary: "Cria uma companhia",
    description: "O `id` da nova companhia volta nulo na resposta.",
    params: fields.company,
    response: { company: ref("Company") },
  }),
  authenticate(),
  validateRequest({
    name: Joi.string().max(255).required(),
    otherNames: Joi.string().max(255).allow(""),
    nationalityId: JoiEntityId.allow(null),
    foundationDate: Joi.string().allow("", null),
    foundationPlace: Joi.string().max(255).allow(""),
    dissolutionDate: Joi.string().allow("", null),
    path: Joi.string().allow("", null),
    notes: Joi.string().allow("", null),
    bibliography: Joi.string().allow("", null),
    citation: Joi.string().allow("", null),
    visible: Joi.number().allow(null),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    const company = (await CompanyBaseRepo.insert(payload))[0];

    res.sendResult({ company: company.sanitized() });
  }),
);

routes.post(
  "/getInfo",
  describeRoute({
    summary: "Consulta os dados de uma companhia",
    description: "Para incluir fotos e trabalhos, use `/company/getRecord`, que é pública.",
    params: { id: "ID da companhia" },
    response: { company: ref("Company") },
    errors: ["ERR_API_COMPANY_NOT_FOUND"],
  }),
  authenticate(),
  validateRequest({
    id: JoiEntityId,
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    const company = await CompanyBaseRepo.findById(payload.id);
    if (!company) throw new Error("ERR_API_COMPANY_NOT_FOUND");
    res.sendResult({ company: company.sanitized() });
  }),
);

routes.post(
  "/update",
  describeRoute({
    summary: "Altera uma companhia",
    description: "Só os campos enviados são alterados, mas `name` é sempre obrigatório.",
    params: { id: "ID da companhia", ...fields.company },
    response: { company: ref("Company") },
    errors: ["ERR_API_COMPANY_NOT_FOUND"],
  }),
  authenticate(),
  validateRequest({
    id: JoiEntityId,
    name: Joi.string().max(255).required(),
    otherNames: Joi.string().max(255).allow(""),
    nationalityId: JoiEntityId.allow(null),
    foundationDate: Joi.string().allow("", null),
    foundationPlace: Joi.string().max(255).allow(""),
    dissolutionDate: Joi.string().allow("", null),
    path: Joi.string().allow("", null),
    notes: Joi.string().allow("", null),
    bibliography: Joi.string().allow("", null),
    citation: Joi.string().allow("", null),
    visible: Joi.number().allow(null),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    const { id, ...data } = payload;
    let company = await CompanyBaseRepo.findById(id);
    if (!company) throw new Error("ERR_API_COMPANY_NOT_FOUND");
    Object.assign(company, data);
    company = await CompanyBaseRepo.update(company, Object.keys(data));

    res.sendResult({ company: company.sanitized() });
  }),
);

routes.post(
  "/delete",
  describeRoute({
    summary: "Exclui uma companhia",
    params: { id: "ID da companhia" },
  }),
  authenticate(),
  validateRequest({
    id: JoiEntityId,
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    const company = await CompanyBaseRepo.findById(payload.id);
    await CompanyBaseRepo.remove(company);
    res.sendResult();
  }),
);

routes.post(
  "/uploadPicture/:companyId",
  describeRoute({
    summary: "Envia uma foto da companhia",
    params: { companyId: "ID da companhia" },
    upload: true,
    response: { UUID: text("UUID da foto"), url: text("Endereço da foto") },
    errors: ["ERR_API_COMPANY_NOT_FOUND"],
  }),
  authenticate(),
  wrapAsync(async (req, res) => {
    const { companyId } = req.params;

    const company = await CompanyBaseRepo.findById(companyId);
    if (!company) throw new Error("ERR_API_COMPANY_NOT_FOUND");
    const localSource = await ResourceRepository.saveLocal(req);
    const remoteSource = await ResourceRepository.saveRemote(localSource);
    await ResourceRelationBaseRepo.insert({ UUID: remoteSource.UUID, companyId: company.id });
    res.sendResult({ UUID: remoteSource.UUID, url: remoteSource.URL });
  }),
);

routes.post(
  "/removePicture",
  describeRoute({
    summary: "Remove uma foto da companhia",
    params: { companyId: "ID da companhia", UUID: "UUID da foto" },
    errors: ["ERR_API_COMPANY_NOT_FOUND"],
  }),
  authenticate(),
  validateRequest({
    companyId: JoiEntityId,
    UUID: Joi.string().required(),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    const foundCompany = await CompanyBaseRepo.findById(payload.companyId);
    if (!foundCompany) throw new Error("ERR_API_COMPANY_NOT_FOUND");
    await ResourceRepository.delete(payload.UUID);
    res.sendResult();
  }),
);

routes.post(
  "/getRecord",
  describeRoute({
    summary: "Consulta a ficha completa de uma companhia",
    description: "Inclui fotos e os trabalhos das pessoas na companhia.",
    params: { companyId: "ID da companhia" },
    response: {
      company: extend("Company", { nationality: text("Nome da nacionalidade") }),
      pictures: arrayOf(ref("Picture")),
      jobs: arrayOf(extend("Job", {
        person: extend("Person", { nationality: text("Nome da nacionalidade"), role: text("Nome da função") }),
      })),
    },
    errors: ["ERR_API_COMPANY_NOT_FOUND"],
  }),
  validateRequest({
    companyId: JoiEntityId,
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;

    const foundCompany = await CompanyBaseRepo.findById(payload.companyId);
    if (!foundCompany) throw Error("ERR_API_COMPANY_NOT_FOUND");

    const foundJobs = await JobBaseRepo.find({
      companyId: foundCompany.id,
    });
    const jobs = [];

    await Promise.all(
      foundJobs.map(async (job) => {
        const jobInfo = JSON.parse(JSON.stringify(job));
        const foundPerson = job.personId ? await PersonBaseRepo.findById(job.personId) : null;
        const foundRole = job.roleId ? await RoleBaseRepo.findById(job.roleId) : null;
        const nationality = foundPerson && foundPerson.nationalityId ? await NationalityBaseRepo.findById(foundPerson.nationalityId) : null;

        const person = foundPerson ? {
          ...foundPerson,
          nationality: nationality ? nationality.name : null,
          role: foundRole ? foundRole.name : null,
        } : null;

        jobs.push({ ...jobInfo, person });
      }),
    );

    if (foundCompany.nationalityId) {
      const nationality = await NationalityBaseRepo.findById(foundCompany.nationalityId);
      foundCompany.nationality = nationality.name;
    }

    const pictures = await ResourceRepository.findPictures(foundCompany);

    res.sendResult({ company: foundCompany, pictures, jobs });
  }),
);

routes.all(
  "/getAll",
  describeRoute({
    summary: "Lista as companhias",
    response: { companys: arrayOf(ref("Company")) },
  }),
  wrapAsync(async (req, res) => {
    const companys = await CompanyBaseRepo.find();

    res.sendResult({ companys: companys.map(company => company.sanitized()) });
  }),
);
