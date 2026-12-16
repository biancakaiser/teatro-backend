const routes = require("express").Router();

const Joi = require("joi");
const RateLimit = require("express-rate-limit");
const path = require("path");
const Resource = require("../_model/resource.model.js");

const {
  wrapAsync, authenticate, validateRequest, describeRoute,
} = require("./middleware");
const { ref, text } = require("../swagger/helpers");

// ///////////////////////////////////////////////////////////////////////

const resourceAPILimiter = new RateLimit({
  windowMs: 5 * 60 * 1000, // 5 minute window
  max: 200, // requests per windowMs
  delayAfter: 100,
  delayMs: 1000,
});

routes.use(resourceAPILimiter);

// ///////////////////////////////////////////////////////////////////////

module.exports = routes;

routes.post(
  "/uploadLocal",
  describeRoute({
    summary: "Envia uma imagem para o servidor",
    description: "O arquivo fica só no disco do servidor e não é registrado no banco.",
    upload: true,
    response: ref("Resource"),
  }),
  authenticate(),
  wrapAsync(async (req, res) => {
    const resource = await Resource.saveLocal(req);
    res.sendResult(await resource.getInfo(["fileName"]));
  }),
);

routes.post(
  "/uploadRemote",
  describeRoute({
    summary: "Envia uma imagem para o armazenamento remoto",
    upload: true,
    response: ref("Resource"),
  }),
  authenticate(),
  wrapAsync(async (req, res) => {
    const localResource = await Resource.saveLocal(req, {}, 10);
    const remoteResource = await Resource.saveRemote(localResource);

    res.sendResult(await remoteResource.getInfo(["fileName"]));
  }),
);

routes.post(
  "/getUrl",
  describeRoute({
    summary: "Consulta o endereço de um arquivo",
    params: { fileName: "**UUID** do arquivo (apesar do nome do campo)" },
    response: { fileUrl: text("Endereço do arquivo") },
    errors: ["ERR_NOT_FOUND", "FORBIDDEN"],
  }),
  authenticate(),
  validateRequest({
    fileName: Joi.string().max(50).required(),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    const resourceUrl = await Resource.getUrl(payload.fileName);

    res.sendResult({ fileUrl: resourceUrl });
  }),
);

routes.post(
  "/remove",
  describeRoute({
    summary: "Torna um arquivo privado",
    description: "O arquivo deixa de ser público, mas não é apagado.",
    params: { fileName: "**UUID** do arquivo (apesar do nome do campo)" },
  }),
  authenticate(["ADMIN"]),
  validateRequest({
    fileName: Joi.string().max(50).required(),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    await Resource.remove(payload.fileName);

    res.sendResult();
  }),
);

routes.post(
  "/updateInfo",
  describeRoute({
    summary: "Altera a descrição e a fonte de um arquivo",
    description: "Campos vazios ou nulos são ignorados.",
    params: { UUID: "UUID do arquivo", description: "Descrição da imagem", origin: "Fonte da imagem" },
    example: { UUID: "texto", description: "Fachada do teatro", origin: "Acervo municipal" },
  }),
  authenticate(),
  validateRequest({
    UUID: Joi.string().max(255).required(),
    description: Joi.string().allow("", null),
    origin: Joi.string().allow("", null),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    await Resource.updateInfo(
      payload.UUID,
      payload.description,
      payload.origin,
    );
    res.sendResult();
  }),
);

routes.post(
  "/getInfo",
  describeRoute({
    summary: "Consulta a descrição e a fonte de um arquivo",
    params: { UUID: "UUID do arquivo" },
    response: { description: text("Descrição da imagem"), origin: text("Fonte da imagem") },
    errors: ["ERR_NOT_FOUND"],
  }),
  authenticate(),
  validateRequest({
    UUID: Joi.string().max(255).required(),
  }),
  wrapAsync(async (req, res) => {
    const { payload } = res.locals;
    const resources = await Resource.findByUUID(payload.UUID);
    if (resources.length === 0) {
      throw Error("ERR_NOT_FOUND");
    }
    res.sendResult({
      description: resources[0].description,
      origin: resources[0].origin,
    });
  }),
);

routes.get(
  "/:fileName",
  describeRoute({
    summary: "Baixa uma imagem guardada no servidor",
    params: { fileName: { description: "Nome do arquivo, com extensão", example: "foto.jpg" } },
    file: "image/jpeg",
    errors: ["ERR_NOT_FOUND"],
  }),
  wrapAsync(async (req, res) => {
    const { fileName } = req.params;
    const filePath = path.resolve("./temp_uploads/", fileName);
    res.sendFile(filePath);
  }),
);
