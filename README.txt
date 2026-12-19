The Mwekera Tree Collection - website folder

What is here
  index.html        home page
  map.html          Find a tree (search, map, photo and GPS)
  finder.js         the page's behaviour
  api.php           reads the trees from your MySQL database (read-only)
  dbtest.php        a check page that shows whether PHP can reach the database
  data/trees.json   a saved copy of the data, used only if the database is unreachable
  img/              142 field photographs
  *.css             the design (tokens, shared top bar, home page, finder)

NOT included on purpose: config.php
  It holds your database password, so it stays on your computer and on the host.
  Put your own config.php in this folder before you upload (the one you already edited).

Upload: put everything INSIDE this folder into the htdocs folder of your InfinityFree account
(not the folder itself), using FTP.

Then open, in this order:
  https://YOUR-DOMAIN/dbtest.php   should say "It works online!"
  https://YOUR-DOMAIN/api.php      should show JSON starting {"trees":[
  https://YOUR-DOMAIN/             the home page
  https://YOUR-DOMAIN/map.html     Find a tree
When everything works, delete dbtest.php from the host.
