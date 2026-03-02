import { dialogFallback } from "./fallbackauthdialog.js";
import { forwardMailToMiddleTier  } from "./middle-tier-calls";
import { handleClientSideErrors } from "./error-handler";


let retryGetMiddletierToken = 0;

export async function forwardMail(messageId, callback, onTokenAcquired) {
  try {
    let middletierToken = await Office.auth.getAccessToken({
      allowSignInPrompt: true,
      forMSGraphAccess: true,
    });
    if (onTokenAcquired) {
      onTokenAcquired();
    }
    let response = await forwardMailToMiddleTier(middletierToken, messageId);
    if (!response) {
      throw new Error("Middle tier didn't respond");
    } else if (response.claims) {
      let mfaMiddletierToken = await Office.auth.getAccessToken({
        authChallenge: response.claims,
      });
      response = await forwardMailToMiddleTier(mfaMiddletierToken, messageId);
    }
    if (response.error) {
      await handleAADErrors(response, callback, middletierToken, messageId, onTokenAcquired);
    } else {
      retryGetMiddletierToken = 0;
      callback(response);
    }
  } catch (exception) {
    if (exception.code) {
      if (handleClientSideErrors(exception)) {
        dialogFallback(callback, messageId, onTokenAcquired);
      }
    } else {
      console.error("EXCEPTION: " + JSON.stringify(exception));
      throw exception;
    }
  }
}

async function handleAADErrors(response, callback, middletierToken, messageId, onTokenAcquired) {
  if (response.error_description && response.error_description.indexOf("AADSTS500133") !== -1 && retryGetMiddletierToken === 0) {
    retryGetMiddletierToken++;
    const newToken = await Office.auth.getAccessToken({
      allowSignInPrompt: false,
      forMSGraphAccess: true,
    });
  const retryResponse = await forwardMailToMiddleTier(newToken, messageId);
  callback(retryResponse);
  } else {
    retryGetMiddletierToken = 0;
    dialogFallback(callback, messageId, onTokenAcquired);
  }
}
