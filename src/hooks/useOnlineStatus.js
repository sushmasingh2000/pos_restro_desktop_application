import { useState, useEffect } from "react";

const useOnlineStatus = () => {
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  useEffect(() => {
    let stopped = false;

    const checkServerConnection = async () => {
      try {
        const response = await fetch("http://localhost:9036/api/v1/connection-status", {
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Connection status unavailable");
        const data = await response.json();
        if (!stopped) setIsOnline(data.online === true);
      } catch (_) {
        if (!stopped) setIsOnline(false);
      }
    };

    checkServerConnection();
    const intervalId = window.setInterval(checkServerConnection, 10000);

    return () => {
      stopped = true;
      window.clearInterval(intervalId);
    };
  }, []);

  return isOnline;
};

export default useOnlineStatus;