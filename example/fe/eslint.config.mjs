import { loadHfs, starciFeConfig } from "@starci/eslint-canon-fe"
import { grammarConfig } from "@starci/eslint-grammar"

const hfs = loadHfs(import.meta.url)

export default [...starciFeConfig({ hfs }), ...grammarConfig({ hfs })]
