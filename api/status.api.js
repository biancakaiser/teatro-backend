const statusRoutes = require("express").Router();
const appConfig = require("../app_config.js");
const { wrapAsync, describeRoute } = require("./middleware");
const { text, bool } = require("../swagger/helpers");
const { getConnection } = require("../core/database.js");

statusRoutes.get(
  "/",
  describeRoute({
    summary: "Consulta o status do servidor",
    rawResponse: true,
    response: {
      serverName: text("Nome da aplicação"),
      apiVersion: text("Versão da API"),
      environment: text("Ambiente em execução (prod, dev, local ou test)"),
      commit: text("Commit em execução"),
      db_online: bool("Indica se a conexão com o banco de dados funciona"),
    },
  }),
  wrapAsync(async (req, res) => {
    let dbOnline = false;
    try {
      const result = await getConnection().raw("select 1+1 as result");
      if (result[0][0].result !== 2) throw new Error();
      dbOnline = true;
    } catch (error) {
      dbOnline = false;
      console.error(error);
    }

    res.json({
      serverName: appConfig.name,
      apiVersion: appConfig.version,
      environment: appConfig.environment,
      commit: appConfig.commit,
      db_online: dbOnline,
    });
  }),
);

module.exports = statusRoutes;
