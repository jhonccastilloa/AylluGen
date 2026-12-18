import "./shared/constants/config";
import { buildContainer } from "./composition/container";
import { buildInfrastructure } from "./composition/infrastructure";
import App from "./server";

const infrastructure = buildInfrastructure();
const container = buildContainer(infrastructure);
const app = new App(
  container.controllers,
  infrastructure.logger,
  infrastructure.shutdown,
);
app.listen();
