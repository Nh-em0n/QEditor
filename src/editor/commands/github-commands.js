/* GitHub commands. Importing this module registers them. */
import { cmd } from "../commands.js";
import { signIn, signOut, showPicker, commitChanges, isAuthed } from "../github.js";

/** Set or clear the GitHub personal access token. */
cmd('gh.auth', 'GitHub', 'Set Token…', '', signIn, { checked: isAuthed });
/** Choose a repository from the authenticated user's GitHub account. */
cmd('gh.repo', 'GitHub', 'Open Repository…', '', () => showPicker('repos'));
/** Browse and open a file from the selected GitHub repository. */
cmd('gh.file', 'GitHub', 'Open File…', '', () => showPicker('files'));
/** Commit all edited GitHub files with a single commit message. */
cmd('gh.commit', 'GitHub', 'Commit Changes…', '', commitChanges);
/** Forget the stored GitHub token. */
cmd('gh.signOut', 'GitHub', 'Sign Out', '', signOut);
