const SessionRepository = require("../../repositories/session.repository");
const UserRepository = require("../../repositories/user.repository");

module.exports =
  (authorizedRoles = null) => {
    const middleware = async (req, res, next) => {
      let token = req.body.token || req.cookies.token;
      // if token is still not found, block request
      if (!token) {
        next(Error("UNAUTHORIZED"));
      }

      try {
        const session = await SessionRepository.findByToken(token);

        if (!session) {
          next(Error("FORBIDDEN"));
        } else {
          const isValidSession = await session.validateToken();
          const { user } = session;
          if (authorizedRoles === null || authorizedRoles.includes(user.role)) {
            res.locals.requestingUser = user;
            res.locals.currentSession = session;
            next();
          } else {
            next(Error("FORBIDDEN"));
          }
        }
      } catch (error) {
        next(Error("UNAUTHORIZED"));
      }
    };

    // lidos pelo gerador da documentação (swagger/build_spec.js)
    middleware.requiresAuth = true;
    middleware.authorizedRoles = authorizedRoles;
    return middleware;
  };
