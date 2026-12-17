import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import ErrorBoundary from './ErrorBoundary';
import reportWebVitals from './reportWebVitals';
import { Toaster } from 'react-hot-toast';
import { QueryClient, QueryClientProvider } from "react-query";
import { Provider } from 'react-redux';
import store, { persistor } from './Shared/redux/store/store';
import { PersistGate } from 'redux-persist/integration/react';
import 'bootstrap/dist/css/bootstrap.min.css';
import { installClientLogger } from './utils/clientLogger';

// Panel ke errors / atke API calls ka log (offline me bhi jama) — master panel ke Server Logs me
installClientLogger();
 

document.addEventListener("wheel", (event) => {
  const input = event.target;
  if (input instanceof HTMLInputElement && input.type === "number") {
    input.blur();
  }
}, true);

const queryClient = new QueryClient();
const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <Provider store={store}>
      <PersistGate loading={null} persistor={persistor}>
        <QueryClientProvider client={queryClient}>
          <ErrorBoundary>
            <App />
          </ErrorBoundary>
          <Toaster
            toastOptions={{
              className: "",
              style: {
                border: `1px solid `,
                color: "#25D366",
                fontSize: "15px",
                marginBottom: "100px",
                borderRadius: "10px",
              },
            }}
            autoClose={1000}
            limit={1}
          />
        </QueryClientProvider>
      </PersistGate>
    </Provider>
  </React.StrictMode>
);

reportWebVitals();
