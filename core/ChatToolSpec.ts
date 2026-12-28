import type {Awaitable, PlainObject} from '@xh/hoist/core';
import type {ReactElement, ReactNode} from 'react';
import type {ChatModel, ChatPartRenderContext} from './ChatModel';
import type {ChatToolCallPart} from './message/ChatPart';

/**
 * Declares a tool the model can call, and how the chat displays its calls. A spec describes one of
 * three kinds of tool:
 *
 *  - A client tool, with `execute`. The {@link ChatModel} runs it in the browser when the model
 *    calls it, sends the result back, and continues the turn. Client tools are how a model acts on
 *    the app - changing a dashboard, opening a view, filtering a grid.
 *  - An interactive tool, with `interactive: true`. The user answers each call through its
 *    `renderer`, which passes the answer to {@link ChatModel.addToolOutputAsync}. The turn
 *    pauses until every such call is answered.
 *  - A backend tool, with neither. The backend runs it and streams its result, and the spec only
 *    configures how its calls display. A call that ends its step with no result fails with an
 *    error result, as a call to an unknown tool does, so the turn never waits on it.
 */
export interface ChatToolSpec {
    /** Name the model calls the tool by. Unique among the chat's tools. */
    name: string;

    /** What the tool does and when to use it - sent to the model. */
    description?: string;

    /** JSON Schema for the tool's input object - sent to the model. Default takes no input. */
    parameters?: PlainObject;

    /**
     * Run the tool. The return value is the result sent to the model: strings as is, anything
     * else as JSON. A thrown error becomes an error result, which the model sees and can recover
     * from. Return {@link chatToolResult} to pass the chat options with the result, such as the
     * result sets the call produced.
     */
    execute?: (input: PlainObject, context: ChatToolContext) => Awaitable<any>;

    /**
     * True for a tool the user answers, rather than code - see the interactive tools above. Ignored
     * if `execute` is set. Default false.
     */
    interactive?: boolean;

    /**
     * True to have the user approve each call before it runs, or a function to decide per call.
     * Applies to client tools only. Default false.
     */
    needsApproval?: boolean | ((input: PlainObject) => boolean);

    /**
     * True to let the user allow this tool for the rest of the conversation, from its approval
     * card. Later calls of the tool then run with no approval, until the chat clears or loads
     * another thread, or the app calls {@link ChatModel.resetAllowedTools}. An allowed tool skips
     * `needsApproval` entirely, a function included, so leave it off a tool that asks only for
     * some inputs. Use it for frequent changes that are easy to undo. No effect on a server
     * agent's approvals, which ask call by call. Default false: each call that needs approval asks.
     */
    canAllowForConversation?: boolean;

    /**
     * The question that asks the user to approve a call, in place of the generic "Allow this action
     * to run?" - a string, or a function of the call's input, which may return rich content. Say
     * what the call will do in the user's terms, such as "Sell 2,000 NVDA at market?", and name any
     * work it discards.
     */
    approvalPrompt?: string | ((input: PlainObject) => ReactNode);

    /**
     * False to refuse calls from a generative UI `callTool` action, so that only the model calls
     * the tool, under its own approval. For a tool that changes what the user may do, where a
     * button the model wrote could frame the approval falsely. Default true.
     */
    allowActions?: boolean;

    /**
     * What a call will do, shown on its approval card while it waits for approval. A function of
     * the call's input, which may return rich content - such as "Will hide 3 columns: Id, Seller
     * and Region." Or true, for a tool with `display: 'inline'`, to render the call's own output
     * as the preview. Default none: an inline call renders nothing until approved, and nothing if
     * denied.
     */
    preview?: boolean | ((input: PlainObject) => ReactNode);

    /**
     * True to send this tool to the model. Default true for client and interactive tools, false
     * for backend tools, whose specs the backend declares to the model itself.
     */
    sendToModel?: boolean;

    /** Title for the tool call card. Defaults to the tool name, humanized. */
    displayName?: string;

    /** Icon for the tool call card. */
    icon?: ReactElement;

    /** One-line summary of a call, shown next to its title - e.g. the city it looked up. */
    summary?: (part: ChatToolCallPart) => string;

    /**
     * Custom rendering for calls to this tool, in place of the default input and output display.
     * Required for an interactive tool, as the default card cannot answer a call.
     *
     * The chat renders the result as the body of a component of its own, mounted only while the
     * body shows - not while its card is collapsed. The renderer may therefore call React hooks,
     * such as `useLocalModel()` for a model it owns, as long as it follows the rules of hooks. It
     * re-renders only when its part changes, or when an observable it reads changes.
     */
    renderer?: (part: ChatToolCallPart, context: ChatPartRenderContext) => ReactNode;

    /**
     * How calls to this tool display - see {@link ChatToolDisplay}. Default `card`, or `timeline`
     * for a call that a sub-agent makes. A call that started a sub-agent hides whatever its spec
     * says, as the sub-agent's row stands for it, unless it fails or waits for the user.
     */
    display?: ChatToolDisplay;

    /**
     * Items for the quiet caption row under an inline call, before its View input toggle, such as
     * a minimal button that acts on what the call showed. Only a call that shows its output, in
     * state `output-available`, gets them. They show with the row: on hover or focus. A Hoist
     * button there takes View input's look. Called as the call renders, so the items follow the
     * observables they read. Inline display only.
     */
    captionItems?: (part: ChatToolCallPart, context: ChatPartRenderContext) => ReactNode[];
}

/**
 * How the calls to a tool display in a reply - see {@link ChatToolSpec.display}.
 *
 *  - `card` - a quiet row with the call's title, summary and status, that opens to show the
 *    call's input and output, or the output of `renderer`. Consecutive calls of one step fold into
 *    one "Used 3 tools" row. The default.
 *  - `inline` - the output of `renderer` alone, as part of the reply. A tool with no `renderer`
 *    shows the call's output itself once it has one, as markdown if it is text. The rendered
 *    output is the call's progress, so a status line shows only while the input streams, or if
 *    the call fails, is denied or is cancelled. A quiet toggle to view the input shows on hover.
 *    A denied call renders no output. A call that waits for approval shows the approval panel, and
 *    no output unless `preview` is true. For tools that show UI to the user, such as those of a
 *    `ChatUiCatalog`, and for a tool whose result is the answer.
 *  - `timeline` - a row in the reply's activity timeline: one compact block that sums up an
 *    agent's run in a single line, and opens to list every call, with the text between calls as
 *    narration. For agents that make many calls per reply. A call that waits for approval or for
 *    an answer shows its panel or its tool call card under the line, open or not.
 *  - `hidden` - nothing, unless a call waits for the user to approve or answer it. Hidden calls
 *    count in no summary.
 */
export type ChatToolDisplay = 'card' | 'inline' | 'timeline' | 'hidden';

/** Passed to {@link ChatToolSpec.execute}. */
export interface ChatToolContext {
    /** The chat whose model called the tool. */
    chatModel: ChatModel;

    /** Id of the call being run. */
    toolCallId: string;

    /**
     * Aborts if the turn stops, with a {@link ChatAbortError} as its reason. Long-running tools
     * should honor it.
     */
    signal: AbortSignal;
}
