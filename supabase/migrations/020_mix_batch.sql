-- Förderung direkt auf einen Durchgang buchen
alter table mixes add column feed_alt_batch uuid references batches(id) on delete set null;
alter table mixes add column feed_neu_batch uuid references batches(id) on delete set null;
