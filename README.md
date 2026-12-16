# Teatro Backend

This is the backend for the Teatro Musicado SP project, a Node.js application for managing the related data.

## Prerequisites

- Node.js (version 18 or higher)
- npm or yarn
- MySql 8.1

## Installation

1. Clone the repository:
   ```
   git clone <repository-url>
   cd teatro-backend
   ```

2. Install dependencies:
   ```
   npm install
   ```

### Required Environment Variables

Create a `.env` file in the root directory with the following variables to configure the database connection (refer to `env_example.txt` for a template):

- `TYPEORM_HOST`: Database host (e.g., localhost)
- `TYPEORM_USERNAME`: Database username
- `TYPEORM_PASSWORD`: Database password
- `TYPEORM_DATABASE`: Database name
- `TYPEORM_PORT`: Database port (e.g., 3306 for MySQL)
- `NODE_ENV`: Environment (`dev`, `local`, `test` or `prod`)

Example `.env` file:

```
TYPEORM_HOST=localhost
TYPEORM_USERNAME=root
TYPEORM_PASSWORD=password
TYPEORM_DATABASE=teatro
TYPEORM_PORT=3306
NODE_ENV=dev
```

## Running the Application

1. Ensure the database is set up and running.
2. Start the server:
   ```
   npm start
   ```
   Or for development:
   ```
   npm run dev
   ```

The server will run on the port specified in the configuration (default is 8089).

## Testing

Run tests with:
```
npm test
```

## API Documentation

Start the server and open [http://localhost:8089/v1/docs](http://localhost:8089/v1/docs) (Swagger UI). You can search the routes, see their fields and permissions, and send requests from the browser. The raw OpenAPI document, which Postman and Insomnia can import, is at `/v1/docs/openapi.json`.

The documentation is available when `NODE_ENV` is `dev`, `local` or `test`. In any other environment, including `prod`, it is off unless `SWAGGER_ENABLED=true`.

### Documenting a route

Fields, types and permissions are read from `validateRequest()` and `authenticate()`, so they are never written twice. Only the texts and the response go in `describeRoute()`, the first handler of each route:

```js
routes.post(
  "/getInfo",
  describeRoute({
    summary: "Consulta os dados de um teatro",
    params: { theaterId: "ID do teatro" },
    response: { theaterInfo: ref("Theater") },
    errors: ["ERR_API_THEATER_NOT_FOUND"],
  }),
  validateRequest({ theaterId: JoiEntityId }),
  // ...
);
```

All options are described in `api/middleware/describeRoute.js`. After changing a route, run the check below. It fails if a route or field is missing a description, and it does not need a database:

```
npm run test:docs
```

## Contributing

Please follow standard Git practices and ensure all tests pass before submitting changes.