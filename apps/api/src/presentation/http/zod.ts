import { z } from "zod";
import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";

// HTTP schemas must be created after extension, even when controllers load first.
extendZodWithOpenApi(z);

export { z };
