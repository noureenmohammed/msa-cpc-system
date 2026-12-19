import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientSession, Collection, Db, Document, GridFSBucket, MongoClient } from 'mongodb';

// One MongoClient per service, one database per service (MONGODB_DB_NAME).
// Never open another service's database: call that service instead.
@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private client?: MongoClient;
  private database?: Db;

  constructor(private readonly config: ConfigService) {}

  async onModuleInit() {
    const uri = this.config.get<string>('MONGODB_URI');
    const dbName = this.config.get<string>('MONGODB_DB_NAME');
    if (!uri || !dbName || uri.includes('<db_password>')) {
      throw new Error(
        'Set MONGODB_URI (with real credentials) and MONGODB_DB_NAME in this service .env',
      );
    }

    this.client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
    try {
      await this.client.connect();
      this.database = this.client.db(dbName); // explicit DB selection per service
      await this.database.command({ ping: 1 });
      await this.createIndexes();
      console.log(`Connected to MongoDB Atlas database: ${dbName}`);
    } catch (error) {
      await this.client.close();
      throw error; // failed connection aborts startup
    }
  }

  private async createIndexes() {
    for (const name of ['students', 'academic_years', 'level_enrollments']) {
      await this.collection(name).createIndex({ id: 1 }, { unique: true });
    }
    await this.collection('students').createIndex({ universityId: 1 }, { unique: true });
    await this.collection('academic_years').createIndex({ label: 1 }, { unique: true });
    await this.collection('academic_years').createIndex({ isCurrent: 1 }, { unique: true, partialFilterExpression: { isCurrent: true } });
    await this.collection('level_enrollments').createIndex({ studentId: 1, academicYearId: 1, semester: 1 }, { unique: true });
  }

  transaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
    if (!this.client) throw new Error('Database is not ready');
    return this.client.withSession((session) => session.withTransaction(() => work(session)));
  }

  bucket(bucketName: string) {
    if (!this.database) throw new Error('Database is not ready');
    return new GridFSBucket(this.database, { bucketName });
  }

  async onModuleDestroy() {
    await this.client?.close();
  }

  collection<T extends Document = Document>(name: string): Collection<T> {
    if (!this.database) throw new Error('Database is not ready');
    return this.database.collection<T>(name);
  }

  // Public numeric ids: one counter document per collection name.
  async nextId(name: string): Promise<number> {
    const counter = await this.collection<{ _id: string; value: number }>('counters').findOneAndUpdate(
      { _id: name },
      { $inc: { value: 1 } },
      { upsert: true, returnDocument: 'after' },
    );
    if (!counter) throw new Error(`Could not create id for ${name}`);
    return counter.value;
  }
}
