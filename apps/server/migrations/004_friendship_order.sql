-- Il vincolo user_a < user_b usava la collation del database: con en_US.utf8 (immagine postgres:16)
-- "hr..." viene prima di "ND...", al contrario di JavaScript, e la richiesta d'amicizia falliva.
-- Lo rifacciamo con l'ordine dei byte ("C"), lo stesso di pair() in friends.ts. Le righe già salvate
-- rispettano entrambi gli ordini, quindi restano valide.
ALTER TABLE friendship DROP CONSTRAINT IF EXISTS friendship_check;
ALTER TABLE friendship ADD CONSTRAINT friendship_check CHECK (user_a COLLATE "C" < user_b COLLATE "C");
