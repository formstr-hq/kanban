import { createRoot } from "react-dom/client";
import "@formstr/common-ui/styles.css";
import "./styles/themes.css";
import "./styles/app.css";
import "./styles/profiles.css";
import App from "./app/App";
createRoot(document.getElementById("root")!).render(<App />);
