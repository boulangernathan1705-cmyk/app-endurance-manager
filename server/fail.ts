// Une erreur avec son code HTTP. À part de core.ts : le relais du mur (relay/worker.ts) n'a besoin que de ça, et ne doit
// pas être republié chaque fois que le reste du serveur ou le catalogue change.
export class HttpError extends Error {
  declare status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export const fail: (status: number, message: string) => never = (status, message) => {
  throw new HttpError(status, message);
};
