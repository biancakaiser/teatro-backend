const Joi = require("joi");

module.exports = (requestSchema) => {
	const middleware = (req, res, next) => {
		res.locals.payloadSchema = requestSchema;
		return Joi.validate(req.body.data, requestSchema)
			.then((validatedPayload) => {
				res.locals.payload = validatedPayload;
				next();
			})
			.catch(next);
	};

	// lido pelo gerador da documentação (swagger/build_spec.js)
	middleware.requestSchema = requestSchema;
	return middleware;
};
