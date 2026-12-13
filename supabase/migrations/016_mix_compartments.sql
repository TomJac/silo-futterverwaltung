-- Förderung gezielt in einzelne Abteile (leer = ganzer Stall)
alter table mixes add column feed_alt_comps smallint[];
alter table mixes add column feed_neu_comps smallint[];
