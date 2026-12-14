# The show

How to show Promenade to an audience on the real city (S1.11-01). The environment is the compose project `promenade-show`, the home of the real data ([development guide, "The show's environment"](development.md#the-shows-environment)); the script of the show, step by step, is completed with the parts it shows (S1.11-01, part 8).

## Before the show

1. On the machine of the show, from the repository:

   ```bash
   pnpm show:up
   ```

   The first run fetches the extract of the country and the Sources of the city's popularity, makes the city, publishes it and prepares its demo area — about twenty minutes, most of them downloads. Every later run downloads nothing new and changes nothing, and takes a minute or two for the build of the image.

2. Take a backup, the data's only copy:

   ```bash
   pnpm show:backup
   ```

## The addresses

| What                                         | Where                                           |
| -------------------------------------------- | ----------------------------------------------- |
| The application and the public web           | http://localhost:8380                           |
| The interface of the Authentication emulator | http://localhost:4300                           |
| The object store (S3 interface)              | http://localhost:8733                           |
| Postgres                                     | `localhost:5733`, user and password `promenade` |
| The mail catcher                             | http://localhost:8325                           |

## What is shown

- **The real city**, published from the extract of its country, with its Key Places chosen by popularity.
- **The demo area** of its centre (`apps/api/data/demo-areas`), whose Places carry their photographs from Wikimedia Commons: on the Routes offered, on a saved Route, on its Route Page — each with its author and licence one tap away behind the camera, under the list of stops.
