import type {ChatMessage} from '../message/ChatMessage';
import type {ChatSendSpec} from '../ChatModel';

/**
 * What a {@link ChatComposerModel} needs from the conversation it sends to. `ChatModel` implements
 * it. Implement it to use the composer over an app's own state, without a `ChatModel` - for
 * example an "Ask the assistant" box that sends elsewhere.
 *
 * Only `isBusy` and `sendAsync` are required. Stop, per-thread drafts and the status region's
 * stall, retry and refresh states need the turn loop, so the composer offers them only when the
 * host is a `ChatModel`.
 *
 * The composer reads these members in computed values, so make them observable for the composer
 * to update as they change.
 */
export interface ChatComposerHost {
    /**
     * True while a reply is in progress. The composer cannot send while busy, unless the host is a
     * `ChatModel` whose `sendWhileBusy` is 'stopAndSend'.
     */
    readonly isBusy: boolean;

    /**
     * Why sending must wait, or null to allow it. While set, the composer disables Send and shows
     * the reason. Omit it to never block.
     */
    readonly sendBlockedReason?: string;

    /**
     * Messages of the conversation, oldest first. Omit it to turn off
     * {@link ChatComposerModel.recallLastMessage}.
     */
    readonly messages?: Pick<ChatMessage, 'isUser' | 'text'>[];

    /**
     * Send a user message. The composer calls it only when it can send - see
     * {@link ChatComposerModel.canSend} - with its trimmed text and its files, and clears its draft
     * as it does.
     */
    sendAsync(spec: ChatSendSpec): Promise<void>;
}
