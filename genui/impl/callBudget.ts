import type {ChatModel} from '../../core';
import {ChatUiCallBudget} from '../ChatUiCallBudget';

/** The budget of a chat. One per `ChatModel`, for as long as the chat lives. @internal */
export function getCallBudget(chatModel: ChatModel): ChatUiCallBudget {
    let ret = budgets.get(chatModel);
    if (!ret) {
        ret = new ChatUiCallBudget();
        budgets.set(chatModel, ret);
    }
    return ret;
}

//------------------
// Implementation
//------------------
const budgets = new WeakMap<ChatModel, ChatUiCallBudget>();
