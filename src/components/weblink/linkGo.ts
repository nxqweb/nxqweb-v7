import { createContext, useContext } from "react";

// How a Web Link page opens another one without loading everything again. pages/WebLink.tsx hands the real one down.
const LinkGo = createContext<(href: string) => void>((href) => { window.location.href = href; });
export const LinkGoProvider = LinkGo.Provider;
export const useGo = () => useContext(LinkGo);
