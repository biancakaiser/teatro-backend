const routes = require("express").Router();
const Joi = require("joi");
const RateLimit = require("express-rate-limit");

const general = require("../core/utils/general.js");
const {
  wrapAsync, authenticate, validateRequest, describeRoute,
} = require("./middleware");
const fields = require("../swagger/fields");
const {
  ref, text, number, arrayOf,
} = require("../swagger/helpers");
const { Session } = require("../entities/session.entity");
const { UserRolesEnum } = require("../entities/user.entity");
const SessionRepository = require("../repositories/session.repository");
const UserRepository = require("../repositories/user.repository");

// ///////////////////////////////////////////////////////////////////////

const userAPILimiter = new RateLimit({
  windowMs: 5 * 60 * 1000, // 5 minute window
  max: 200, // requests per windowMms
  delayAfter: 100,
  delayMs: 1000,
});

routes.use(userAPILimiter);

// ///////////////////////////////////////////////////////////////////////

module.exports = routes;

routes.post(
  "/signup",
  describeRoute({
    summary: "Cadastra um usuário",
    params: { ...fields.user, password: { description: "Senha", example: "minhaSenha123" } },
    statuses: { 409: "E-mail já cadastrado. O corpo é `{ \"success\": true }`: verifique o status HTTP" },
  }),
  validateRequest({
    firstName: Joi.string().min(2).max(100).required(),
    lastName: Joi.string().min(2).max(100).required(),
    email: Joi.string().email().required(),
    password: Joi.string().max(100).required(),
    cpf: Joi.string().min(11).max(14).required(),
    dob: Joi.string().length(10).required(),
    role: Joi.string().allow("", null),
  }),
  wrapAsync(async (_req, res) => {
    const { payload: userData } = res.locals;
    try {
      await UserRepository.insert(userData);
    } catch (error) {
      if (error.code == "ER_DUP_ENTRY") {
        res.status(409).sendResult();
        return;
      }
      throw error; // jogar novamente o erro para o router fazer o handle
    }
    res.sendResult();
  }),
);

routes.post(
  "/login",
  describeRoute({
    summary: "Faz login",
    description: "Grava o cookie `token`, válido por 90 dias, e devolve o mesmo token na resposta.",
    params: { email: fields.user.email, password: { description: "Senha", example: "minhaSenha123" } },
    response: {
      token: text("Token de acesso"),
      id: number("ID do usuário"),
      email: text("E-mail"),
      firstName: text("Primeiro nome"),
      lastName: text("Sobrenome"),
      role: text("Tipo de usuário", { enum: Object.values(UserRolesEnum) }),
    },
    errors: ["ERR_API_INCORRECT_EMAIL_OR_PASSWORD"],
  }),
  validateRequest({
    email: Joi.string().email().required(),
    password: Joi.string().max(100).required(),
  }),
  wrapAsync(async (_req, res) => {
    const { payload } = res.locals;

    const user = await UserRepository.findByEmail(payload.email);
    const isPasswordValid = user ? (await user.validatePassword(payload.password, user.password)) : false;

    if (!isPasswordValid) {
      throw new Error("ERR_API_INCORRECT_EMAIL_OR_PASSWORD");
    }

    const [session] = await SessionRepository.insert(new Session({ user, creationDate: general.makeDateTime() }));

    res.cookie("token", session.token, {
      maxAge: 90 * 24 * 60 * 60 * 1000, // expires in 90 days
      httpOnly: true,
    });

    res.sendResult({
      token: session.token,
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
    });
  }),
);

routes.post(
  "/logout",
  describeRoute({
    summary: "Encerra a sessão",
    description: "Remove a sessão e apaga o cookie `token`.",
  }),
  authenticate(),
  validateRequest({}),
  wrapAsync(async (_req, res) => {
    const { requestingUser, currentSession } = res.locals;
    await SessionRepository.remove({ id: currentSession.id });
    res.clearCookie("token");
    res.sendResult();
  }),
);

routes.post(
  "/getInfo",
  describeRoute({
    summary: "Consulta o usuário logado",
    response: ref("User"),
  }),
  authenticate(),
  validateRequest({}),
  wrapAsync(async (_req, res) => {
    const { requestingUser } = res.locals;
    const user = await UserRepository.findById(requestingUser.id);
    res.sendResult(user.sanitized());
  }),
);

routes.post(
  "/updateInfo",
  describeRoute({
    summary: "Altera os dados de um usuário",
    description: "Altera o próprio usuário. Um ADMIN pode alterar outro usuário informando `userId`.",
    params: {
      userId: "ID do usuário a alterar. Só tem efeito para ADMIN",
      firstName: fields.user.firstName,
      lastName: fields.user.lastName,
      cpf: fields.user.cpf,
      dob: fields.user.dob,
    },
    example: { firstName: "Maria", lastName: "Silva" },
    response: ref("User"),
  }),
  authenticate(),
  validateRequest({
    userId: general.JoiEntityId,
    firstName: Joi.string().min(2).max(100),
    lastName: Joi.string().min(2).max(100),
    cpf: Joi.string().min(11).max(14),
    dob: Joi.string().length(10),
  }),
  wrapAsync(async (_req, res) => {
    const { requestingUser, payload } = res.locals;
    let user;
    // switch user if admin and userId was sent
    if ((await requestingUser.isAdmin()) && payload.userId) {
      user = await UserRepository.findById(payload.userId);
      payload.userId = undefined;
      delete payload.userId;
    } else {
      user = await UserRepository.findById(requestingUser.id);
    }
    // atualizar os campos
    Object.entries(payload).forEach(([key, value]) => {
      user[key] = value;
    });
    // atualizar a entidade
    user = await UserRepository.update(user, Object.keys(payload));

    res.sendResult(user.sanitized());
  }),
);

routes.post(
  "/changePassword",
  describeRoute({
    summary: "Altera a senha de um usuário",
    description: "Altera a própria senha. Um ADMIN pode alterar a de outro usuário informando `userId`, sem a senha atual.",
    params: {
      newPassword: { description: "Nova senha", example: "novaSenha123" },
      currentPassword: { description: "Senha atual. Dispensável quando um ADMIN informa `userId`", example: "minhaSenha123" },
      userId: "ID do usuário a alterar. Só tem efeito para ADMIN",
    },
    example: { currentPassword: "minhaSenha123", newPassword: "novaSenha123" },
    response: ref("User"),
    errors: ["ERR_API_INCORRECT_CURRENT_PASSWORD"],
  }),
  authenticate(),
  validateRequest({
    newPassword: Joi.string().max(100).required(),
    currentPassword: Joi.string().max(100),
    userId: general.JoiEntityId,
  }),
  wrapAsync(async (_req, res) => {
    let user;
    const { requestingUser, payload } = res.locals;

    if ((await requestingUser.isAdmin()) && payload.userId) {
      user = await UserRepository.findById(payload.userId);
    } else {
      user = await UserRepository.findById(requestingUser.id);
      try {
        await user.validatePassword(payload.currentPassword);
      } catch (error) {
        throw Error("ERR_API_INCORRECT_CURRENT_PASSWORD");
      }
    }

    user.password = payload.newPassword;
    user = await UserRepository.update(user, ["password"]);

    res.sendResult(user);
  }),
);

routes.post(
  "/exclude",
  describeRoute({
    summary: "Exclui um usuário",
    params: { userId: "ID do usuário a excluir" },
  }),
  authenticate([UserRolesEnum.ADMIN]),
  validateRequest({
    userId: general.JoiEntityId.required(),
  }),
  wrapAsync(async (_req, res) => {
    const { payload } = res.locals;

    const user = await UserRepository.findById(payload.userId);

    await UserRepository.remove(user);

    res.sendResult();
  }),
);

routes.post(
  "/findAll",
  describeRoute({
    summary: "Lista os usuários",
    response: { users: arrayOf(ref("User")) },
  }),
  authenticate([UserRolesEnum.ADMIN]),
  validateRequest({}),
  wrapAsync(async (_req, res) => {
    const allUsers = await UserRepository.find({});

    res.sendResult({
      users: allUsers.map(user => user.sanitized()),
    });
  }),
);
