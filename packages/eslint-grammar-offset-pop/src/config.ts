import { commonGrammarConfig, commonGrammarPackagesConfig } from "@starci/eslint-grammar-common"

/**
 * Attach the Common API laws for a front end selecting Offset Pop.
 *
 * @param input - The front-end HFS view from the universal canon's loadHfs.
 * @returns Common's rules at error under the shared starci-grammar namespace, with the offset-pop family selected.
 */
export const offsetPopGrammarConfig = ({ hfs }: { hfs: Parameters<typeof commonGrammarConfig>[0]["hfs"] }): ReturnType<typeof commonGrammarConfig> => commonGrammarConfig({ hfs, family: "offset-pop" })

/**
 * The same family rules for the front-end files of an app's root workspace packages (every `.tsx` file and the slots the project declares `lint: "fe"`, ext/manifest.json packages).
 *
 * @param input - The package view of the app root from the universal canon's loadPackagesHfs.
 * @returns Common's rules at error under the shared starci-grammar namespace, over the package files.
 */
export const offsetPopGrammarPackagesConfig = ({ hfs }: { hfs: Parameters<typeof commonGrammarConfig>[0]["hfs"] }): ReturnType<typeof commonGrammarConfig> => commonGrammarPackagesConfig({ hfs, family: "offset-pop" })
