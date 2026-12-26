import { start } from "./app/app.ts";
import { mount } from "./ui/plain.ts";
start(document.querySelector("#app")!, mount);
