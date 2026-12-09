import {isString} from 'lodash';
import type {ChatPartRenderContext} from '../../core';
import type {ChatUiComponentSpec, ChatUiDataPropSpec} from '../ChatUiComponentSpec';

/**
 * The reference props of a component, each as a spec.
 * @internal
 */
export function getDataProps(component: ChatUiComponentSpec): ChatUiDataPropSpec[] {
    return (component.dataProps ?? []).map(it => (isString(it) ? {name: it} : it));
}

/**
 * True while the message that holds a part streams. Observes only which message streams, so that
 * an observer re-renders as a turn starts or ends, not on each change to the reply.
 * @internal
 */
export function isMessageStreaming(context: ChatPartRenderContext): boolean {
    const {chatModel, messageId} = context;
    return chatModel != null && chatModel.streamingMessageId === messageId;
}
