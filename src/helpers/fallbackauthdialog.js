import { LogLevel, PublicClientApplication } from "@azure/msal-browser";
import { forwardMailToMiddleTier } from "./middle-tier-calls";

const clientId = "YOUR-CLIENT-ID"; //This is your client ID
const accessScope = `api://${YOUR-DOMAIN}/${clientId}/access_as_user`; //This is your scope value
const loginRequest = {
  scopes: [accessScope]
};

const msalConfig = {
  auth: {
    clientId: clientId,
    authority: "https://login.microsoftonline.com/{YOUR-TENANT-ID}",//Replace this with Tenant Id
    redirectUri: "https://{YOUR-DOMAIN}/fallbackauthdialog.html",  //This is Fallback Redirect URI
    navigateToLoginRequestUrl: false,
  },
  cache: {
    cacheLocation: "localStorage", 
    storeAuthStateInCookie: true, 
  },
  system: {
    loggerOptions: {
      loggerCallback: (level, message, containsPii) => {
        if (containsPii) {
          return;
        }
        switch (level) {
          case LogLevel.Error:
            console.error(message);
            return;
          case LogLevel.Info:
            console.info(message);
            return;
          case LogLevel.Verbose:
            console.debug(message);
            return;
          case LogLevel.Warning:
            console.warn(message);
            return;
        }
      },
    },
  },
};

const publicClientApp = new PublicClientApplication(msalConfig);

let loginDialog = null;
let homeAccountId = null;
let callbackFunction = null;
let storedMessageId = null;
let tokenAcquiredHandler = null;

Office.onReady(() => {
  if (Office.context.ui.messageParent) {
    publicClientApp
      .handleRedirectPromise()
      .then(handleResponse)
      .catch((error) => {
        console.log(error);
        Office.context.ui.messageParent(JSON.stringify({ status: "failure", result: error }));
      });

    if (localStorage.getItem("loggedIn") === "yes") {
      publicClientApp.acquireTokenRedirect(loginRequest);
    } else {
      publicClientApp.loginRedirect(loginRequest);
    }
  }
});

function handleResponse(response) {
  if (response.tokenType === "id_token") {
    console.log("LoggedIn");
    localStorage.setItem("loggedIn", "yes");
  } else {
    console.log("token type is:" + response.tokenType);
    Office.context.ui.messageParent(
      JSON.stringify({
        status: "success",
        result: response.accessToken,
        accountId: response.account.homeAccountId,
      })
    );
  }
}

export async function dialogFallback(callback, messageId, onTokenAcquired) {
  // Attempt to acquire token silently if user is already signed in.
  storedMessageId = messageId;
  callbackFunction = callback;
  tokenAcquiredHandler = onTokenAcquired;
  if (homeAccountId !== null) {
    try {
      const result = await publicClientApp.acquireTokenSilent(loginRequest);

      if (result && result.accessToken) {

        if (tokenAcquiredHandler) {
          tokenAcquiredHandler();
        }

        const response = await forwardMailToMiddleTier(result.accessToken, messageId);
        callbackFunction(response);
        return;
      }

    } catch (silentError) {
      console.warn("Silent token failed. Falling back to dialog.", silentError);
      // Continue to popup fallback
    }
  }
  const url = "/fallbackauthdialog.html";
  showLoginPopup(url);
}

async function processMessage(arg) {
  let messageFromDialog = JSON.parse(arg.message);

  if (messageFromDialog.status === "success") {
    // We now have a valid access token.
    loginDialog.close();

    // Configure MSAL to use the signed-in account as the active account for future requests.
    const homeAccount = publicClientApp.getAccountByHomeId(messageFromDialog.accountId);
    if (homeAccount) {
      homeAccountId = messageFromDialog.accountId; 
      publicClientApp.setActiveAccount(homeAccount);
    }
    if (tokenAcquiredHandler) {
      tokenAcquiredHandler();
    }
    const response = await forwardMailToMiddleTier(messageFromDialog.result, storedMessageId);
    
    callbackFunction(response);
  } else if (
    messageFromDialog.error === undefined &&
    messageFromDialog.result.errorCode === undefined
  ) {
    // Need to pick the user to use to auth
  } else {
    loginDialog.close();
    if (messageFromDialog.error) {
      console.error(JSON.stringify(messageFromDialog.error.toString()));
    } else if (messageFromDialog.result) {
      console.error(JSON.stringify(messageFromDialog.result.errorMessage.toString()));
    }
  }
}

function showLoginPopup(url) {
  var fullUrl =
    location.protocol + "//" + location.hostname + (location.port ? ":" + location.port : "") + url;

  Office.context.ui.displayDialogAsync(fullUrl, { height: 60, width: 30 }, function (result) {
    console.log("Dialog has initialized. Wiring up events");
    loginDialog = result.value;
    loginDialog.addEventHandler(Office.EventType.DialogMessageReceived, processMessage);
  });
}
