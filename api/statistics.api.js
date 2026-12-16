const routes = require("express").Router();
const RateLimit = require("express-rate-limit");

const { wrapAsync, describeRoute } = require("./middleware");
const { number } = require("../swagger/helpers");

const { TheaterBaseRepo, PlayBaseRepo, CompanyBaseRepo, PersonBaseRepo } = require("../repositories/repositories");

const statisticsAPILimiter = new RateLimit({
	windowMs: 5 * 60 * 1000, // 5 minute window
	max: 200, // requests per windowMs
	delayAfter: 100,
	delayMs: 1000,
});

routes.use(statisticsAPILimiter);

module.exports = routes;

routes.all("/show", describeRoute({
	summary: "Consulta os totais cadastrados",
	response: {
		totalTheater: number("Total de teatros"),
		totalPlay: number("Total de peças"),
		totalCompany: number("Total de companhias"),
		totalPerson: number("Total de pessoas"),
	},
}), wrapAsync(async (req, res) => {
	const [totalTheater, totalPlay, totalCompany, totalPerson] = await Promise.all([
		TheaterBaseRepo.getCount(),
		PlayBaseRepo.getCount(),
		CompanyBaseRepo.getCount(),
		PersonBaseRepo.getCount(),
	]);

	res.sendResult({
		totalTheater,
		totalPlay,
		totalCompany,
		totalPerson,
	});
}));
