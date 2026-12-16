/** Aceita a descrição de um campo como texto ou como { description, example }. */
module.exports.normalizeField = (field) => {
	if (!field) return {};
	return typeof field === "string" ? { description: field } : field;
};
