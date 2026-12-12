import type { Instrumentation } from "next";
import { requestErrorLog } from "@/lib/request-logging";

export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  console.error(JSON.stringify(requestErrorLog(error, request, context)));
};
